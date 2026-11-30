import type { Context } from 'hono';
import type { Bindings } from '../index';
import {
  hashPassword,
  verifyPassword,
  generateTokenHex,
  sha256Hex,
  getCustomerSessionCookie,
  setCustomerSessionCookie,
  clearCustomerSessionCookie,
  getAuthenticatedCustomer,
} from '../lib/auth';

type AppContext = Context<{ Bindings: Bindings }>;

function normalizePhone(raw: unknown): string | null {
  let cleaned = String(raw || '').trim().replace(/[\s\-\(\)\.]/g, '');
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

function normalizeEmail(raw: unknown): string | null {
  const email = String(raw || '').trim().toLowerCase();
  if (email.length < 5 || email.length > 120) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/**
 * POST /api/auth/signup
 */
export async function handleCustomerSignup(c: AppContext): Promise<Response> {
  const body = (await c.req.json().catch(() => null)) as {
    name?: unknown;
    phone?: unknown;
    email?: unknown;
    password?: unknown;
  } | null;

  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid request body' }, 400);
  }

  const name = String(body.name || '').trim();
  if (name.length < 2 || name.length > 80) {
    return c.json({ error: 'Name must be between 2 and 80 characters' }, 400);
  }

  const phone = normalizePhone(body.phone);
  if (!phone) {
    return c.json({ error: 'Please enter a valid 10-digit Indian mobile number' }, 400);
  }

  const email = normalizeEmail(body.email);
  if (!email) {
    return c.json({ error: 'Please enter a valid email address' }, 400);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 6) {
    return c.json({ error: 'Password must be at least 6 characters' }, 400);
  }

  // Check if phone or email already registered
  const existing = await c.env.DB.prepare(
    `SELECT id, phone, email FROM customers WHERE phone = ? OR lower(email) = ? LIMIT 1`
  )
    .bind(phone, email)
    .first<{ id: number; phone: string; email: string }>();

  if (existing) {
    const field = existing.phone === phone ? 'phone number' : 'email';
    return c.json(
      { error: `An account with this ${field} already exists. Please log in instead.` },
      409
    );
  }

  // Hash password
  const passwordHash = await hashPassword(password);

  // Insert customer
  const insertRes = await c.env.DB.prepare(
    `INSERT INTO customers (name, phone, email, password_hash, created_at)
     VALUES (?, ?, ?, ?, datetime('now'))`
  )
    .bind(name, phone, email, passwordHash)
    .run();

  const customerId = insertRes.meta?.last_row_id;
  if (!customerId) {
    return c.json({ error: 'Failed to create customer account' }, 500);
  }

  // Create 30-day session
  const rawToken = generateTokenHex();
  const tokenHash = await sha256Hex(rawToken);

  await c.env.DB.prepare(
    `INSERT INTO customer_sessions (token_hash, customer_id, created_at, expires_at)
     VALUES (?, ?, datetime('now'), datetime('now', '+30 days'))`
  )
    .bind(tokenHash, customerId)
    .run();

  setCustomerSessionCookie(c, rawToken);

  // Link any past guest orders matching that phone or email
  await c.env.DB.prepare(
    `UPDATE orders SET customer_id = ? WHERE customer_id IS NULL AND (phone = ? OR lower(email) = ?)`
  )
    .bind(customerId, phone, email)
    .run();

  return c.json(
    {
      ok: true,
      customer: {
        id: customerId,
        name,
        phone,
        email,
      },
    },
    201
  );
}

/**
 * POST /api/auth/login
 */
export async function handleCustomerLogin(c: AppContext): Promise<Response> {
  const body = (await c.req.json().catch(() => null)) as {
    identifier?: unknown;
    password?: unknown;
  } | null;

  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid request body' }, 400);
  }

  const rawIdentifier = String(body.identifier || '').trim();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!rawIdentifier) {
    return c.json({ error: 'Phone number or email is required' }, 400);
  }

  if (!password) {
    return c.json({ error: 'Password is required' }, 400);
  }

  const cleanPhone = normalizePhone(rawIdentifier);
  const cleanEmail = rawIdentifier.toLowerCase();

  // Find customer by phone or email
  const customer = await c.env.DB.prepare(
    `SELECT id, name, phone, email, password_hash
     FROM customers
     WHERE phone = ? OR lower(email) = ?
     LIMIT 1`
  )
    .bind(cleanPhone || rawIdentifier, cleanEmail)
    .first<{
      id: number;
      name: string;
      phone: string;
      email: string;
      password_hash: string;
    }>();

  if (!customer) {
    return c.json({ error: 'Invalid phone/email or password' }, 401);
  }

  const isValidPassword = await verifyPassword(password, customer.password_hash);
  if (!isValidPassword) {
    return c.json({ error: 'Invalid phone/email or password' }, 401);
  }

  // Create 30-day session
  const rawToken = generateTokenHex();
  const tokenHash = await sha256Hex(rawToken);

  await c.env.DB.prepare(
    `INSERT INTO customer_sessions (token_hash, customer_id, created_at, expires_at)
     VALUES (?, ?, datetime('now'), datetime('now', '+30 days'))`
  )
    .bind(tokenHash, customer.id)
    .run();

  setCustomerSessionCookie(c, rawToken);

  // Link any unlinked past orders
  await c.env.DB.prepare(
    `UPDATE orders SET customer_id = ? WHERE customer_id IS NULL AND (phone = ? OR lower(email) = ?)`
  )
    .bind(customer.id, customer.phone, customer.email.toLowerCase())
    .run();

  return c.json({
    ok: true,
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
    },
  });
}

/**
 * POST /api/auth/logout
 */
export async function handleCustomerLogout(c: AppContext): Promise<Response> {
  const token = getCustomerSessionCookie(c);
  if (token && typeof token === 'string' && token.trim().length === 64) {
    const tokenHash = await sha256Hex(token.trim());
    await c.env.DB.prepare(`DELETE FROM customer_sessions WHERE token_hash = ?`)
      .bind(tokenHash)
      .run();
  }

  clearCustomerSessionCookie(c);
  return c.json({ ok: true });
}

/**
 * GET /api/auth/me
 */
export async function handleCustomerMe(c: AppContext): Promise<Response> {
  const customer = await getAuthenticatedCustomer(c);
  if (!customer) {
    return c.json({ authenticated: false });
  }

  return c.json({
    authenticated: true,
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
    },
  });
}

/**
 * GET /api/customer/orders
 */
export async function handleGetCustomerOrders(c: AppContext): Promise<Response> {
  const customer = await getAuthenticatedCustomer(c);
  if (!customer) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const { results: orders } = await c.env.DB.prepare(
    `SELECT id, order_ref, status, payment_mode, total_amount, cod_advance_required,
            advance_paid_amount, cod_due_amount, shipping_method, shipping_amount,
            delivery_estimate, tracking_note,
            address, city, pincode, created_at
     FROM orders
     WHERE customer_id = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 50`
  )
    .bind(customer.id)
    .all<{
      id: number;
      order_ref: string;
      status: string;
      payment_mode: string;
      total_amount: number;
      cod_advance_required: number;
      advance_paid_amount: number;
      cod_due_amount: number;
      shipping_method: string | null;
      shipping_amount: number | null;
      delivery_estimate: string;
      tracking_note: string;
      address: string;
      city: string;
      pincode: string;
      created_at: string;
    }>();

  if (!orders || orders.length === 0) {
    return c.json({ ok: true, orders: [] });
  }

  const orderIds = orders.map((o) => o.id);
  const placeholders = orderIds.map(() => '?').join(',');

  const { results: itemRows } = await c.env.DB.prepare(
    `SELECT oi.id, oi.order_id, oi.product_id, oi.size, oi.quantity, oi.price,
            COALESCE(p.name, oi.product_id) AS product_name, p.image_key
     FROM order_items oi
     LEFT JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id IN (${placeholders})
     ORDER BY oi.id ASC`
  )
    .bind(...orderIds)
    .all<{
      id: number;
      order_id: number;
      product_id: number;
      size: string;
      quantity: number;
      price: number;
      product_name: string;
      image_key: string | null;
    }>();

  const itemsByOrder = new Map<number, typeof itemRows>();
  for (const item of itemRows ?? []) {
    const list = itemsByOrder.get(item.order_id) || [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const fullOrders = orders.map((o) => ({
    order_ref: o.order_ref,
    status: o.status,
    payment_mode: o.payment_mode,
    total_amount: Number(o.total_amount),
    shipping_method: o.shipping_method || 'standard',
    shipping_amount: Number(o.shipping_amount) || 0,
    cod_advance_required: Number(o.cod_advance_required) || 0,
    advance_paid_amount: Number(o.advance_paid_amount) || 0,
    cod_due_amount: Number(o.cod_due_amount) || 0,
    delivery_estimate: o.delivery_estimate || '5 to 7 business days',
    tracking_note: o.tracking_note || '',
    address: o.address,
    city: o.city,
    pincode: o.pincode,
    created_at: o.created_at,
    items: (itemsByOrder.get(o.id) || []).map((i) => ({
      product_id: i.product_id,
      product_name: i.product_name,
      image_key: i.image_key,
      size: i.size,
      quantity: Number(i.quantity),
      price: Number(i.price),
    })),
  }));

  return c.json({ ok: true, orders: fullOrders });
}
