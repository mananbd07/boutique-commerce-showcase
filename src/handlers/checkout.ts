import type { Context } from 'hono';
import type { Bindings } from '../index';
import { createRazorpayOrder, verifyRazorpayWebhookSignature } from '../lib/razorpay';
import { getAuthenticatedCustomer } from '../lib/auth';
import { notifyOwnerWhatsApp, type WhatsAppOrderData } from '../lib/whatsapp';

type AppContext = Context<{ Bindings: Bindings }>;

interface CheckoutItemInput {
  productId?: unknown;
  size?: unknown;
  quantity?: unknown;
}

interface NormalizedItem {
  productId: number;
  size: string;
  quantity: number;
}

interface OrderRow {
  id: number;
  order_ref: string;
  customer_id?: number | null;
  customer_name: string;
  phone: string;
  email: string | null;
  address: string;
  city: string;
  pincode: string;
  payment_mode: 'cod' | 'online';
  status: string;
  total_amount: number;
  cod_advance_required: number;
  advance_paid_amount: number;
  cod_due_amount: number;
  shipping_method?: string;
  shipping_amount?: number;
  delivery_estimate?: string;
  tracking_note?: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  created_at: string;
}

interface OrderItemRow {
  id: number;
  product_id: number;
  product_name: string;
  image_key: string | null;
  size: string;
  quantity: number;
  price: number;
}

interface SettingRow {
  key: string;
  value: string;
}

/**
 * Releases stock from orders stuck in 'awaiting_payment' past their expires_at timestamp.
 * Returns the number of orders released.
 */
export async function releaseExpiredOrders(db: D1Database): Promise<number> {
  const { results: expiredOrders } = await db
    .prepare(
      `SELECT id FROM orders
       WHERE status = 'awaiting_payment'
         AND stock_released = 0
         AND expires_at IS NOT NULL
         AND expires_at <= datetime('now')`
    )
    .all<{ id: number }>();

  if (!expiredOrders || expiredOrders.length === 0) {
    return 0;
  }

  let releasedCount = 0;

  for (const order of expiredOrders) {
    // Atomically transition the order to cancelled + stock_released = 1.
    // Only if changes === 1 do we restore stock, ensuring no double-restoration.
    const updateRes = await db
      .prepare(
        `UPDATE orders
         SET status = 'cancelled', stock_released = 1
         WHERE id = ? AND status = 'awaiting_payment' AND stock_released = 0`
      )
      .bind(order.id)
      .run();

    const changes = updateRes.meta?.changes ?? 0;
    if (changes === 1) {
      const { results: items } = await db
        .prepare(
          `SELECT product_id, size, quantity FROM order_items WHERE order_id = ?`
        )
        .bind(order.id)
        .all<{ product_id: number; size: string; quantity: number }>();

      if (items && items.length > 0) {
        const stockStatements = items.map((item) =>
          db
            .prepare(
              `UPDATE product_sizes
               SET stock = stock + ?
               WHERE product_id = ? AND size = ?`
            )
            .bind(item.quantity, item.product_id, item.size)
        );
        await db.batch(stockStatements);
      }
      releasedCount++;
    }
  }

  return releasedCount;
}

/**
 * Generates unique order_ref in format NB-YYYYMMDD-XXXXXX using crypto.getRandomValues
 */
function generateOrderRef(): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');

  const randomBytes = new Uint8Array(4);
  crypto.getRandomValues(randomBytes);
  const hex = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
    .slice(0, 6);

  return `NB-${yyyy}${mm}${dd}-${hex}`;
}

/**
 * Strips formatting (+91, spaces, hyphens, leading 0) and validates 10-digit Indian mobile.
 */
function sanitizeIndianMobile(phone: string): string | null {
  let cleaned = phone.trim().replace(/[\s\-\(\)\.]/g, '');
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    cleaned = cleaned.slice(1);
  }

  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

/**
 * POST /api/checkout
 */
export async function handleCheckout(c: AppContext): Promise<Response> {
  // 0. Customer Authentication Gate
  const customer = await getAuthenticatedCustomer(c);
  if (!customer) {
    return c.json(
      { error: 'Please log in or sign up with your phone number and email to place an order.' },
      401
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Request body must be an object' }, 400);
  }

  // 1. Customer validation
  const customerName = typeof body.customer_name === 'string' ? body.customer_name.trim() : customer.name;
  if (!customerName) {
    return c.json({ error: 'Full name is required' }, 400);
  }

  const rawPhone = typeof body.phone === 'string' ? body.phone : String(body.phone ?? customer.phone);
  const cleanPhone = sanitizeIndianMobile(rawPhone);
  if (!cleanPhone) {
    return c.json({ error: 'Please enter a valid 10-digit Indian mobile number' }, 400);
  }

  let email: string | null = customer.email;
  if (body.email !== undefined && body.email !== null && String(body.email).trim() !== '') {
    const candidateEmail = String(body.email).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail)) {
      return c.json({ error: 'Please enter a valid email address' }, 400);
    }
    email = candidateEmail;
  }

  const address = typeof body.address === 'string' ? body.address.trim() : '';
  if (!address) {
    return c.json({ error: 'Delivery address is required' }, 400);
  }

  const city = typeof body.city === 'string' ? body.city.trim() : '';
  if (!city) {
    return c.json({ error: 'City is required' }, 400);
  }

  const pincode = String(body.pincode ?? '').trim();
  if (!/^\d{6}$/.test(pincode)) {
    return c.json({ error: 'Please enter a valid 6-digit postal pincode' }, 400);
  }

  const paymentMode = body.payment_mode;
  if (paymentMode !== 'cod' && paymentMode !== 'online') {
    return c.json({ error: 'Payment mode must be either "cod" or "online"' }, 400);
  }

  // 2. Items validation
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return c.json({ error: 'Your cart is empty. Please add items before checking out.' }, 400);
  }

  const rawItems = body.items as CheckoutItemInput[];
  const normalizedItems: NormalizedItem[] = [];

  for (const raw of rawItems) {
    const pid = Number(raw.productId);
    const size = typeof raw.size === 'string' ? raw.size.trim() : '';
    const qty = Number(raw.quantity);

    if (!Number.isInteger(pid) || pid <= 0) {
      return c.json({ error: 'Invalid product ID in cart' }, 400);
    }
    if (!size) {
      return c.json({ error: 'Product size is required for all items' }, 400);
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      return c.json({ error: 'Quantity must be a positive whole number' }, 400);
    }

    normalizedItems.push({ productId: pid, size, quantity: qty });
  }

  // Merge duplicate (productId, size) pairs
  const mergedMap = new Map<string, NormalizedItem>();
  for (const item of normalizedItems) {
    const key = `${item.productId}::${item.size}`;
    const existing = mergedMap.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      mergedMap.set(key, { ...item });
    }
  }
  const items = Array.from(mergedMap.values());

  // 3. Read cod_advance_paise setting from site_settings (default 20000 = ₹200)
  const codSettingRow = await c.env.DB.prepare(
    `SELECT value FROM site_settings WHERE key = 'cod_advance_paise' LIMIT 1`
  ).first<{ value: string }>();

  let configuredCodAdvancePaise = 20000;
  if (codSettingRow && codSettingRow.value !== undefined && codSettingRow.value !== null) {
    const parsed = parseInt(codSettingRow.value, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      configuredCodAdvancePaise = parsed;
    }
  }

  // 4. Query D1 for requested products and their product_sizes rows
  const uniqueProductIds = Array.from(new Set(items.map((i) => i.productId)));
  const placeholders = uniqueProductIds.map(() => '?').join(',');

  const { results: productRows } = await c.env.DB.prepare(
    `SELECT id, name, price FROM products WHERE id IN (${placeholders})`
  )
    .bind(...uniqueProductIds)
    .all<{ id: number; name: string; price: number }>();

  const { results: sizeRows } = await c.env.DB.prepare(
    `SELECT product_id, size, stock FROM product_sizes WHERE product_id IN (${placeholders})`
  )
    .bind(...uniqueProductIds)
    .all<{ product_id: number; size: string; stock: number }>();

  const productMap = new Map((productRows ?? []).map((p) => [p.id, p]));
  const sizeMap = new Map((sizeRows ?? []).map((s) => [`${s.product_id}::${s.size}`, s]));

  // Verify availability & current stock
  for (const item of items) {
    const product = productMap.get(item.productId);
    if (!product) {
      return c.json({ error: `Product #${item.productId} was not found` }, 400);
    }
    const sizeRecord = sizeMap.get(`${item.productId}::${item.size}`);
    if (!sizeRecord) {
      return c.json(
        { error: `Size "${item.size}" is not available for ${product.name}` },
        400
      );
    }
    if (sizeRecord.stock < item.quantity) {
      const msg =
        sizeRecord.stock === 0
          ? `${product.name} (Size ${item.size}) is currently out of stock.`
          : `${product.name} (Size ${item.size}) only has ${sizeRecord.stock} left in stock.`;
      return c.json({ error: msg }, 409);
    }
  }

  // 3. Shipping method and fee calculation (Strict server-side calculation)
  const rawMethod = typeof body.shipping_method === 'string' ? body.shipping_method.toLowerCase().trim() : 'standard';
  const shippingMethod: 'standard' | 'express' = rawMethod === 'express' ? 'express' : 'standard';

  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
  const shippingAmount = shippingMethod === 'express' ? 25000 * totalQuantity : 8000 * totalQuantity;
  const deliveryEstimate = shippingMethod === 'express' ? '2 to 3 business days' : '5 to 7 business days';

  // Calculate subtotal purely from D1 prices in paise
  let subtotalAmountPaise = 0;
  for (const item of items) {
    const product = productMap.get(item.productId)!;
    subtotalAmountPaise += product.price * item.quantity;
  }
  const totalAmountPaise = subtotalAmountPaise + shippingAmount;

  // Determine advance payment for COD vs Online
  const codAdvance = paymentMode === 'cod' ? Math.min(configuredCodAdvancePaise, totalAmountPaise) : 0;
  const codDue = paymentMode === 'cod' ? Math.max(0, totalAmountPaise - codAdvance) : 0;
  const isRazorpayRequired = paymentMode === 'online' || (paymentMode === 'cod' && codAdvance > 0);
  const amountToPay = paymentMode === 'online' ? totalAmountPaise : codAdvance;

  // Fail-fast if Razorpay is required but credentials are missing (before stock is touched)
  if (isRazorpayRequired) {
    const keyId = c.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = c.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      const errMsg =
        paymentMode === 'online'
          ? 'Online payment is temporarily unavailable. Please choose Cash on Delivery.'
          : 'Online ₹200 COD advance payment is temporarily unavailable. Please try again shortly.';
      return c.json({ error: errMsg }, 503);
    }
  }

  const orderRef = generateOrderRef();

  // 5. Build and execute atomic D1 batch
  const batchStatements: D1PreparedStatement[] = [];

  // Deduct stock (CHECK (stock >= 0) enforces atomicity against concurrent checkout)
  for (const item of items) {
    batchStatements.push(
      c.env.DB.prepare(
        `UPDATE product_sizes SET stock = stock - ? WHERE product_id = ? AND size = ?`
      ).bind(item.quantity, item.productId, item.size)
    );
  }

  // Insert order
  if (isRazorpayRequired) {
    batchStatements.push(
      c.env.DB.prepare(
        `INSERT INTO orders (
          order_ref, customer_id, customer_name, phone, email, address, city, pincode,
          payment_mode, status, total_amount, cod_advance_required, advance_paid_amount, cod_due_amount,
          shipping_method, shipping_amount,
          expires_at, stock_released, delivery_estimate, tracking_note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, 0, ?, ?, ?, datetime('now', '+15 minutes'), 0, ?, '')`
      ).bind(
        orderRef,
        customer.id,
        customerName,
        cleanPhone,
        email,
        address,
        city,
        pincode,
        paymentMode,
        totalAmountPaise,
        codAdvance,
        codDue,
        shippingMethod,
        shippingAmount,
        deliveryEstimate
      )
    );
  } else {
    // Pure instant COD without advance (only if cod_advance_paise is configured to 0)
    batchStatements.push(
      c.env.DB.prepare(
        `INSERT INTO orders (
          order_ref, customer_id, customer_name, phone, email, address, city, pincode,
          payment_mode, status, total_amount, cod_advance_required, advance_paid_amount, cod_due_amount,
          shipping_method, shipping_amount,
          expires_at, stock_released, delivery_estimate, tracking_note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'cod', 'pending', ?, 0, 0, ?, ?, ?, NULL, 0, ?, '')`
      ).bind(
        orderRef,
        customer.id,
        customerName,
        cleanPhone,
        email,
        address,
        city,
        pincode,
        totalAmountPaise,
        totalAmountPaise,
        shippingMethod,
        shippingAmount,
        deliveryEstimate
      )
    );
  }

  // Insert order items using (SELECT id FROM orders WHERE order_ref = ?)
  for (const item of items) {
    const product = productMap.get(item.productId)!;
    batchStatements.push(
      c.env.DB.prepare(
        `INSERT INTO order_items (order_id, product_id, size, quantity, price)
         VALUES ((SELECT id FROM orders WHERE order_ref = ?), ?, ?, ?, ?)`
      ).bind(orderRef, item.productId, item.size, item.quantity, product.price)
    );
  }

  try {
    await c.env.DB.batch(batchStatements);
  } catch (err: unknown) {
    const errMessage = String((err as { message?: string })?.message ?? err);
    if (/constraint/i.test(errMessage)) {
      return c.json(
        { error: 'One or more items just went out of stock. Please review your cart.' },
        409
      );
    }
    console.error('[checkout] D1 batch execution error:', err);
    return c.json({ error: 'Failed to create order. Please try again.' }, 500);
  }

  // 6. If Razorpay is required (Online or ₹200-Advance COD), create Razorpay order
  if (isRazorpayRequired) {
    try {
      const notes: Record<string, string> = {
        order_ref: orderRef,
        customer_name: customerName,
        phone: cleanPhone,
        payment_mode: paymentMode === 'online' ? 'online' : 'cod_advance',
      };
      if (paymentMode === 'cod') {
        notes.cod_due_paise = String(codDue);
      }

      const rzpOrder = await createRazorpayOrder(c.env, {
        amountPaise: amountToPay,
        receipt: orderRef,
        notes,
      });

      await c.env.DB.prepare(
        `UPDATE orders SET razorpay_order_id = ? WHERE order_ref = ?`
      )
        .bind(rzpOrder.id, orderRef)
        .run();

      return c.json(
        {
          ok: true,
          payment_mode: paymentMode,
          requires_razorpay: true,
          order_ref: orderRef,
          subtotal_amount: subtotalAmountPaise,
          shipping_method: shippingMethod,
          shipping_amount: shippingAmount,
          delivery_estimate: deliveryEstimate,
          total_amount: totalAmountPaise,
          amount_to_pay: amountToPay,
          cod_advance_required: codAdvance,
          cod_due_amount: codDue,
          currency: 'INR',
          razorpay_order_id: rzpOrder.id,
          razorpay_key_id: c.env.RAZORPAY_KEY_ID,
          customer: {
            name: customerName,
            email: email || '',
            phone: cleanPhone,
          },
        },
        201
      );
    } catch (rzpErr) {
      console.error('[checkout] Razorpay API call failed:', rzpErr);

      // Immediately cancel the order and restore stock atomically
      const rollbackStatements: D1PreparedStatement[] = [
        c.env.DB.prepare(
          `UPDATE orders SET status = 'cancelled', stock_released = 1 WHERE order_ref = ?`
        ).bind(orderRef),
      ];

      for (const item of items) {
        rollbackStatements.push(
          c.env.DB.prepare(
            `UPDATE product_sizes SET stock = stock + ? WHERE product_id = ? AND size = ?`
          ).bind(item.quantity, item.productId, item.size)
        );
      }

      try {
        await c.env.DB.batch(rollbackStatements);
      } catch (rollbackErr) {
        console.error('[checkout] Stock rollback failed:', rollbackErr);
      }

      const failMsg =
        paymentMode === 'online'
          ? 'Unable to initiate online payment. Please try again or choose Cash on Delivery.'
          : 'Unable to initiate ₹200 COD advance payment. Please try again shortly.';
      return c.json({ error: failMsg }, 502);
    }
  }

  // COD success without advance
  const codOrderSummary: WhatsAppOrderData = {
    order_ref: orderRef,
    customer_name: customerName,
    phone: cleanPhone,
    email: email || customer.email,
    address,
    city,
    pincode,
    payment_mode: 'cod',
    shipping_method: shippingMethod,
    shipping_amount: shippingAmount,
    total_paise: totalAmountPaise,
    advance_paise: 0,
    cod_due_paise: totalAmountPaise,
    delivery_estimate: deliveryEstimate,
    items: items.map((i) => ({
      name: productMap.get(i.productId)?.name || `Product #${i.productId}`,
      size: i.size,
      quantity: i.quantity,
      pricePaise: productMap.get(i.productId)?.price || 0,
    })),
  };
  c.executionCtx.waitUntil(notifyOwnerWhatsApp(c.env, codOrderSummary));

  return c.json(
    {
      ok: true,
      payment_mode: 'cod',
      requires_razorpay: false,
      order_ref: orderRef,
      status: 'pending',
      subtotal_amount: subtotalAmountPaise,
      shipping_method: shippingMethod,
      shipping_amount: shippingAmount,
      delivery_estimate: deliveryEstimate,
      total_amount: totalAmountPaise,
      amount_to_pay: 0,
      cod_advance_required: 0,
      cod_due_amount: totalAmountPaise,
    },
    201
  );
}

async function sendWebhookWhatsAppAlert(c: AppContext, orderId: number): Promise<void> {
  try {
    const row = await c.env.DB.prepare(
      `SELECT order_ref, customer_name, phone, email, address, city, pincode,
              payment_mode, total_amount, advance_paid_amount, cod_due_amount,
              shipping_method, shipping_amount, delivery_estimate
       FROM orders WHERE id = ? LIMIT 1`
    )
      .bind(orderId)
      .first<{
        order_ref: string;
        customer_name: string;
        phone: string;
        email: string | null;
        address: string;
        city: string;
        pincode: string;
        payment_mode: string;
        total_amount: number;
        advance_paid_amount: number;
        cod_due_amount: number;
        shipping_method: string | null;
        shipping_amount: number | null;
        delivery_estimate: string | null;
      }>();

    if (!row) return;

    const { results: items } = await c.env.DB.prepare(
      `SELECT oi.size, oi.quantity, oi.price, p.name AS product_name
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?`
    )
      .bind(orderId)
      .all<{
        size: string;
        quantity: number;
        price: number;
        product_name: string | null;
      }>();

    const summary: WhatsAppOrderData = {
      order_ref: row.order_ref,
      customer_name: row.customer_name,
      phone: row.phone,
      email: row.email,
      address: row.address,
      city: row.city,
      pincode: row.pincode,
      payment_mode: row.payment_mode,
      shipping_method: row.shipping_method || 'standard',
      shipping_amount: Number(row.shipping_amount) || 0,
      total_paise: Number(row.total_amount),
      advance_paise: Number(row.advance_paid_amount),
      cod_due_paise: Number(row.cod_due_amount),
      delivery_estimate: row.delivery_estimate || '5 to 7 business days',
      items: (items ?? []).map((i) => ({
        name: i.product_name || 'Item',
        size: i.size,
        quantity: Number(i.quantity),
        pricePaise: Number(i.price),
      })),
    };

    c.executionCtx.waitUntil(notifyOwnerWhatsApp(c.env, summary));
  } catch (err) {
    console.error('[webhook] Failed to prepare WhatsApp alert:', err);
  }
}

/**
 * POST /api/webhooks/razorpay
 */
export async function handleRazorpayWebhook(c: AppContext): Promise<Response> {
  const rawBody = await c.req.text();
  const signatureHeader = c.req.header('x-razorpay-signature');
  const webhookSecret = c.env.RAZORPAY_WEBHOOK_SECRET?.trim();

  if (!webhookSecret) {
    console.error('[webhook] RAZORPAY_WEBHOOK_SECRET is not configured on the Worker');
    return c.json({ error: 'Webhook secret is not configured' }, 500);
  }

  const isValid = await verifyRazorpayWebhookSignature(rawBody, signatureHeader, webhookSecret);
  if (!isValid) {
    console.warn('[webhook] Razorpay webhook signature verification failed');
    return c.json({ error: 'Invalid signature' }, 400);
  }

  let event: {
    event?: string;
    payload?: {
      payment?: { entity?: { id?: string; order_id?: string } };
      order?: { entity?: { id?: string } };
    };
  };

  try {
    event = JSON.parse(rawBody);
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  if (event.event === 'payment.captured' || event.event === 'order.paid') {
    const rzpOrderId =
      event.payload?.payment?.entity?.order_id || event.payload?.order?.entity?.id || null;
    const rzpPaymentId = event.payload?.payment?.entity?.id || null;

    if (rzpOrderId) {
      const order = await c.env.DB.prepare(
        `SELECT id, order_ref, payment_mode, total_amount, cod_advance_required
         FROM orders WHERE razorpay_order_id = ? LIMIT 1`
      )
        .bind(rzpOrderId)
        .first<{
          id: number;
          order_ref: string;
          payment_mode: string;
          total_amount: number;
          cod_advance_required: number;
        }>();

      if (order) {
        if (order.payment_mode === 'cod') {
          // COD advance paid -> transition to 'pending' (confirmed COD order)
          const updateRes = await c.env.DB.prepare(
            `UPDATE orders
             SET status = 'pending',
                 advance_paid_amount = cod_advance_required,
                 razorpay_payment_id = COALESCE(?, razorpay_payment_id)
             WHERE id = ? AND status = 'awaiting_payment'`
          )
            .bind(rzpPaymentId, order.id)
            .run();

          if (updateRes.meta?.changes === 1) {
            await sendWebhookWhatsAppAlert(c, order.id);
          }
        } else {
          // Online full payment paid -> transition to 'paid'
          const updateRes = await c.env.DB.prepare(
            `UPDATE orders
             SET status = 'paid',
                 advance_paid_amount = total_amount,
                 cod_due_amount = 0,
                 razorpay_payment_id = COALESCE(?, razorpay_payment_id)
             WHERE id = ? AND status IN ('awaiting_payment', 'pending')`
          )
            .bind(rzpPaymentId, order.id)
            .run();

          if (updateRes.meta?.changes === 1) {
            await sendWebhookWhatsAppAlert(c, order.id);
          }
        }
      }
    }
  }

  return c.json({ ok: true }, 200);
}

/**
 * GET /api/orders/:orderRef
 */
export async function handleGetOrder(c: AppContext): Promise<Response> {
  const orderRef = c.req.param('orderRef')?.trim();

  if (!orderRef) {
    return c.json({ error: 'Order reference is required' }, 400);
  }

  const order = await c.env.DB.prepare(
    `SELECT id, order_ref, customer_name, phone, email, address, city, pincode,
            payment_mode, status, total_amount, cod_advance_required, advance_paid_amount, cod_due_amount,
            shipping_method, shipping_amount,
            delivery_estimate, tracking_note,
            razorpay_order_id, razorpay_payment_id, created_at
     FROM orders
     WHERE order_ref = ?
     LIMIT 1`
  )
    .bind(orderRef)
    .first<OrderRow>();

  if (!order) {
    return c.json({ error: 'Order not found' }, 404);
  }

  const { results: items } = await c.env.DB.prepare(
    `SELECT oi.id, oi.product_id, oi.size, oi.quantity, oi.price,
            p.name AS product_name, p.image_key
     FROM order_items oi
     JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id = ?
     ORDER BY oi.id ASC`
  )
    .bind(order.id)
    .all<OrderItemRow>();

  const { results: settingRows } = await c.env.DB.prepare(
    `SELECT key, value FROM site_settings`
  ).all<SettingRow>();

  const settings: Record<string, string> = {};
  for (const row of settingRows ?? []) {
    settings[row.key] = row.value;
  }

  const storeName = settings['brand_name'] || settings['hero_name'] || 'packingtoprofit';
  const storeContact = settings['contact_email'] || settings['footer_contact'] || 'hello@example-boutique.in';
  const storeWhatsapp =
    settings['whatsapp_number'] || settings['store_phone'] || settings['contact_phone'] || '';

  return c.json({
    order_ref: order.order_ref,
    customer_name: order.customer_name,
    phone: order.phone,
    email: order.email,
    address: order.address,
    city: order.city,
    pincode: order.pincode,
    payment_mode: order.payment_mode,
    status: order.status,
    total_amount: Number(order.total_amount),
    shipping_method: order.shipping_method || 'standard',
    shipping_amount: Number(order.shipping_amount) || 0,
    cod_advance_required: Number(order.cod_advance_required) || 0,
    advance_paid_amount: Number(order.advance_paid_amount) || 0,
    cod_due_amount: Number(order.cod_due_amount) || 0,
    delivery_estimate: order.delivery_estimate || '5 to 7 business days',
    tracking_note: order.tracking_note || '',
    razorpay_order_id: order.razorpay_order_id,
    razorpay_payment_id: order.razorpay_payment_id,
    created_at: order.created_at,
    items: (items ?? []).map((item) => ({
      product_id: item.product_id,
      product_name: item.product_name,
      image_key: item.image_key,
      size: item.size,
      quantity: Number(item.quantity),
      price: Number(item.price),
    })),
    store: {
      name: storeName,
      contact: storeContact,
      whatsapp: storeWhatsapp,
    },
  });
}
