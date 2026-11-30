export interface RazorpayEnv {
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
}

export interface CreateOrderParams {
  amountPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}

export interface RazorpayOrderResponse {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: string;
  attempts: number;
  notes: Record<string, string>;
  created_at: number;
  [key: string]: unknown;
}

/**
 * Creates an order with Razorpay via their REST API using Basic Auth.
 * Throws a descriptive error if credentials are missing or if the API call fails.
 */
export async function createRazorpayOrder(
  env: RazorpayEnv,
  { amountPaise, receipt, notes }: CreateOrderParams
): Promise<RazorpayOrderResponse> {
  const keyId = env.RAZORPAY_KEY_ID?.trim();
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim();

  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials (RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET) are missing');
  }

  const credentials = btoa(`${keyId}:${keySecret}`);
  const payload = {
    amount: Math.round(amountPaise),
    currency: 'INR',
    receipt,
    notes: notes ?? {},
  };

  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${credentials}`,
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let errorDetail = `HTTP ${response.status}`;
    try {
      const errJson = (await response.json()) as { error?: { description?: string; code?: string } };
      if (errJson?.error?.description) {
        errorDetail = errJson.error.description;
      } else {
        errorDetail = JSON.stringify(errJson);
      }
    } catch {
      const rawText = await response.text().catch(() => '');
      if (rawText) errorDetail = rawText;
    }
    throw new Error(`Razorpay order creation failed: ${errorDetail}`);
  }

  return (await response.json()) as RazorpayOrderResponse;
}

/**
 * Verifies the x-razorpay-signature header against raw webhook payload using HMAC-SHA256
 * and constant-time string comparison.
 */
export async function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  webhookSecret: string
): Promise<boolean> {
  if (!signatureHeader || !webhookSecret) {
    return false;
  }

  const trimmedHeader = signatureHeader.trim().toLowerCase();
  if (!trimmedHeader) {
    return false;
  }

  const encoder = new TextEncoder();
  const keyBuffer = encoder.encode(webhookSecret);
  const dataBuffer = encoder.encode(rawBody);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await crypto.subtle.sign('HMAC', cryptoKey, dataBuffer);
  const digestHex = Array.from(new Uint8Array(signatureBuffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toLowerCase();

  if (digestHex.length !== trimmedHeader.length) {
    return false;
  }

  let mismatch = 0;
  for (let i = 0; i < digestHex.length; i++) {
    mismatch |= digestHex.charCodeAt(i) ^ trimmedHeader.charCodeAt(i);
  }

  return mismatch === 0;
}
