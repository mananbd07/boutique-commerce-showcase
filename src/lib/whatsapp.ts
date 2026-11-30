import type { Bindings } from '../index';

export interface WhatsAppOrderItem {
  name: string;
  size: string;
  quantity: number;
  pricePaise: number;
}

export interface WhatsAppOrderData {
  order_ref: string;
  customer_name: string;
  phone: string;
  email?: string | null;
  address: string;
  city: string;
  pincode: string;
  payment_mode: string;
  shipping_method?: string;
  shipping_amount?: number;
  total_paise: number;
  advance_paise: number;
  cod_due_paise: number;
  delivery_estimate?: string;
  items: WhatsAppOrderItem[];
}

function formatInr(paise: number): string {
  const rupees = Math.round((Number(paise) || 0) / 100);
  return `₹${rupees.toLocaleString('en-IN')}`;
}

function sanitizeDestinationNumber(raw: string): string {
  let cleaned = raw.trim().replace(/[\s\-\(\)\+]/g, '');
  if (cleaned.length === 10 && /^[6-9]\d{9}$/.test(cleaned)) {
    cleaned = '91' + cleaned;
  }
  return cleaned;
}

/**
 * Sends automated WhatsApp order alert to owner.
 * Tries CallMeBot first if CALLMEBOT_API_KEY is configured,
 * or Meta WhatsApp Cloud API if WHATSAPP_CLOUD_TOKEN is configured.
 * Never throws an unhandled exception.
 */
export async function notifyOwnerWhatsApp(
  env: Bindings,
  orderData: WhatsAppOrderData
): Promise<void> {
  try {
    // 1. Get destination WhatsApp number from site_settings or fallback
    let targetPhone = '919876543210';
    try {
      const setting = await env.DB.prepare(
        `SELECT value FROM site_settings WHERE key = 'whatsapp_number' LIMIT 1`
      ).first<{ value: string }>();

      if (setting?.value && setting.value.trim()) {
        targetPhone = sanitizeDestinationNumber(setting.value);
      }
    } catch (dbErr) {
      console.warn('[whatsapp] Could not read whatsapp_number from site_settings:', dbErr);
    }

    // 2. Format itemized list
    const itemsLines = orderData.items.map((item) => {
      const itemTotal = item.pricePaise * item.quantity;
      return `• ${item.name} (${item.size}, Qty: ${item.quantity}) — ${formatInr(itemTotal)}`;
    });

    const paymentLabel =
      orderData.payment_mode === 'online'
        ? 'Online (Prepaid via Razorpay)'
        : orderData.advance_paise > 0
          ? `Cash on Delivery (₹${Math.round(orderData.advance_paise / 100)} Advance Paid)`
          : 'Cash on Delivery';

    const deliveryEstimate = orderData.delivery_estimate || '5 to 7 business days';
    const shippingLabel =
      orderData.shipping_method === 'express'
        ? `Express (₹250/item) — ${formatInr(orderData.shipping_amount ?? 0)}`
        : `Standard (₹80/item) — ${formatInr(orderData.shipping_amount ?? 0)}`;

    // 3. Compose clean, structured alert message
    const lines = [
      `🛍️ *New Order Alert — packingtoprofit*`,
      `*Order Ref:* ${orderData.order_ref}`,
      ``,
      `👤 *Customer Details:*`,
      `• Name: ${orderData.customer_name}`,
      `• Phone: +91 ${orderData.phone}`,
      orderData.email ? `• Email: ${orderData.email}` : null,
      `• Address: ${orderData.address}, ${orderData.city} - ${orderData.pincode}`,
      ``,
      `📦 *Items Ordered:*`,
      ...itemsLines,
      ``,
      `🚚 *Shipping & Delivery:*`,
      `• Shipping Method: ${shippingLabel}`,
      `• Estimated Delivery: ${deliveryEstimate}`,
      ``,
      `💳 *Payment:*`,
      `• Mode: ${paymentLabel}`,
      `• Total Amount: ${formatInr(orderData.total_paise)}`,
      orderData.advance_paise > 0 ? `• Advance Paid: ${formatInr(orderData.advance_paise)}` : null,
      orderData.cod_due_paise > 0 ? `• Balance Due on Delivery: ${formatInr(orderData.cod_due_paise)}` : null,
    ].filter((line): line is string => line !== null);

    const messageText = lines.join('\n');

    // 4. Provider 1: CallMeBot
    const callmebotKey = env.CALLMEBOT_API_KEY?.trim();
    if (callmebotKey) {
      const endpoint = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(
        targetPhone
      )}&text=${encodeURIComponent(messageText)}&apikey=${encodeURIComponent(callmebotKey)}`;

      const res = await fetch(endpoint, { method: 'GET' });
      if (res.ok) {
        console.log(`[whatsapp] CallMeBot notification sent successfully for ${orderData.order_ref}`);
        return;
      }
      const resText = await res.text().catch(() => '');
      console.warn(`[whatsapp] CallMeBot API returned status ${res.status}: ${resText}`);
      return;
    }

    // 5. Provider 2: Meta WhatsApp Cloud API
    const cloudToken = env.WHATSAPP_CLOUD_TOKEN?.trim();
    const phoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (cloudToken && phoneId) {
      const endpoint = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cloudToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: targetPhone,
          type: 'text',
          text: { preview_url: false, body: messageText },
        }),
      });

      if (res.ok) {
        console.log(`[whatsapp] Meta Cloud API notification sent successfully for ${orderData.order_ref}`);
        return;
      }
      const resText = await res.text().catch(() => '');
      console.warn(`[whatsapp] Meta Cloud API returned status ${res.status}: ${resText}`);
      return;
    }

    // Fallback log if no WhatsApp provider secret is configured
    console.log(
      `[whatsapp] No WhatsApp secrets configured (CALLMEBOT_API_KEY or WHATSAPP_CLOUD_TOKEN). Alert logged:\n${messageText}`
    );
  } catch (err) {
    console.error('[whatsapp] notifyOwnerWhatsApp failed cleanly:', err);
  }
}
