import type { Context } from 'hono';
import type { Bindings } from '../index';

export type AppContext = Context<{ Bindings: Bindings }>;

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.substring(i, i + 2), 16);
  }
  return bytes;
}

/**
 * Computes lowercase 64-char SHA-256 hex string of input using Web Crypto API.
 */
export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Hashes password using PBKDF2-SHA256 with 100,000 iterations and 16-byte random salt.
 * Returns pbkdf2_sha256$<iterations>$<hexSalt>$<hexDerivedKey> compatible with verifyPassword.
 */
export async function hashPassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const hexSalt = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const iterations = 100000;
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256 // 32 bytes * 8 = 256 bits
  );

  const derivedHex = Array.from(new Uint8Array(derivedBits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return `pbkdf2_sha256$${iterations}$${hexSalt}$${derivedHex}`;
}

/**
 * Verifies password against pbkdf2_sha256$<iterations>$<hexSalt>$<hexDerivedKey>
 * using Web Crypto API PBKDF2-SHA256 and constant-time byte comparison.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;

  const parts = storedHash.trim().split('$');
  if (parts.length !== 4) return false;

  const [scheme, iterStr, hexSalt, hexExpectedKey] = parts;
  if (scheme !== 'pbkdf2_sha256') return false;

  const iterations = parseInt(iterStr, 10);
  if (!Number.isFinite(iterations) || iterations <= 0) return false;

  try {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );

    const salt = hexToBytes(hexSalt);
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256 // 32 bytes * 8 = 256 bits
    );

    const derivedHex = Array.from(new Uint8Array(derivedBits))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const expected = hexExpectedKey.trim().toLowerCase();
    if (derivedHex.length !== expected.length) return false;

    let diff = 0;
    for (let i = 0; i < derivedHex.length; i++) {
      diff |= derivedHex.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return diff === 0;
  } catch (err) {
    console.error('[auth] Password verification failed:', err);
    return false;
  }
}

/**
 * Computes hash of client IP for stateless rate limiting.
 */
export async function getClientIpHash(c: AppContext): Promise<string> {
  const ip =
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    '127.0.0.1';
  return sha256Hex(ip);
}

/**
 * Checks if IP has >= 5 failed login attempts in the last 15 minutes.
 */
export async function checkRateLimit(
  db: D1Database,
  ipHash: string
): Promise<{ blocked: boolean; count: number }> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM login_attempts
       WHERE ip_hash = ? AND attempted_at >= datetime('now', '-15 minutes')`
    )
    .bind(ipHash)
    .first<{ count: number }>();

  const count = Number(row?.count ?? 0);
  return { blocked: count >= 5, count };
}

/**
 * Records a failed login attempt and prunes attempts older than 1 hour.
 */
export async function recordFailedAttempt(db: D1Database, ipHash: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO login_attempts (ip_hash, attempted_at)
       VALUES (?, datetime('now'))`
    )
    .bind(ipHash)
    .run();

  await db
    .prepare(
      `DELETE FROM login_attempts WHERE attempted_at < datetime('now', '-1 hour')`
    )
    .run();
}

/**
 * Clears failed login attempts for an IP after a successful login.
 */
export async function clearLoginAttempts(db: D1Database, ipHash: string): Promise<void> {
  await db
    .prepare(`DELETE FROM login_attempts WHERE ip_hash = ?`)
    .bind(ipHash)
    .run();
}

/**
 * Generates a 64-char hex cryptographically random token.
 */
export function generateTokenHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Creates an admin session with 7-day expiry and returns the raw session token.
 */
export async function createAdminSession(db: D1Database): Promise<string> {
  const rawToken = generateTokenHex();
  const tokenHash = await sha256Hex(rawToken);

  await db
    .prepare(
      `INSERT INTO admin_sessions (token_hash, created_at, expires_at)
       VALUES (?, datetime('now'), datetime('now', '+7 days'))`
    )
    .bind(tokenHash)
    .run();

  return rawToken;
}

/**
 * Verifies that a session token exists in admin_sessions and has not expired.
 */
export async function verifyAdminSession(
  db: D1Database,
  token: string | undefined
): Promise<boolean> {
  if (!token || typeof token !== 'string' || token.trim().length !== 64) {
    return false;
  }

  const tokenHash = await sha256Hex(token.trim());
  const session = await db
    .prepare(
      `SELECT token_hash FROM admin_sessions
       WHERE token_hash = ? AND expires_at > datetime('now')
       LIMIT 1`
    )
    .bind(tokenHash)
    .first();

  return !!session;
}

/**
 * Deletes a session token from admin_sessions.
 */
export async function deleteAdminSession(
  db: D1Database,
  token: string | undefined
): Promise<void> {
  if (!token || typeof token !== 'string') return;
  const tokenHash = await sha256Hex(token.trim());
  await db
    .prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`)
    .bind(tokenHash)
    .run();
}

/**
 * Extracts admin_session token from Cookie header.
 */
export function getSessionCookie(c: AppContext): string | undefined {
  const cookieHeader = c.req.header('cookie');
  if (!cookieHeader) return undefined;
  const match = cookieHeader.match(/(?:^|;\s*)admin_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

/**
 * Sets HttpOnly admin_session cookie (adds Secure when request URL is https:).
 */
export function setSessionCookie(c: AppContext, token: string): void {
  const isHttps = c.req.url.startsWith('https:');
  const secureFlag = isHttps ? '; Secure' : '';
  const cookieHeader = `admin_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800${secureFlag}`;
  c.header('Set-Cookie', cookieHeader);
}

/**
 * Clears admin_session cookie.
 */
export function clearSessionCookie(c: AppContext): void {
  const isHttps = c.req.url.startsWith('https:');
  const secureFlag = isHttps ? '; Secure' : '';
  const cookieHeader = `admin_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`;
  c.header('Set-Cookie', cookieHeader);
}

/**
 * Verification helper for admin route handlers. Returns false if unauthorized.
 */
export async function requireAdmin(c: AppContext): Promise<boolean> {
  const token = getSessionCookie(c);
  if (!token) return false;
  return verifyAdminSession(c.env.DB, token);
}

// ---------------------------------------------------------------------------
// Customer Auth & Sessions
// ---------------------------------------------------------------------------

export interface AuthenticatedCustomer {
  id: number;
  name: string;
  phone: string;
  email: string;
}

/**
 * Extracts customer_session token from Cookie header.
 */
export function getCustomerSessionCookie(c: AppContext): string | undefined {
  const cookieHeader = c.req.header('cookie');
  if (!cookieHeader) return undefined;
  const match = cookieHeader.match(/(?:^|;\s*)customer_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

/**
 * Sets HttpOnly customer_session cookie for 30 days (adds Secure when request URL is https:).
 */
export function setCustomerSessionCookie(c: AppContext, token: string): void {
  const isHttps = c.req.url.startsWith('https:');
  const secureFlag = isHttps ? '; Secure' : '';
  const cookieHeader = `customer_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000${secureFlag}`;
  c.header('Set-Cookie', cookieHeader);
}

/**
 * Clears customer_session cookie.
 */
export function clearCustomerSessionCookie(c: AppContext): void {
  const isHttps = c.req.url.startsWith('https:');
  const secureFlag = isHttps ? '; Secure' : '';
  const cookieHeader = `customer_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`;
  c.header('Set-Cookie', cookieHeader);
}

/**
 * Returns authenticated customer from customer_session cookie, or null if invalid/expired.
 */
export async function getAuthenticatedCustomer(c: AppContext): Promise<AuthenticatedCustomer | null> {
  const token = getCustomerSessionCookie(c);
  if (!token || typeof token !== 'string' || token.trim().length !== 64) {
    return null;
  }

  const tokenHash = await sha256Hex(token.trim());
  const row = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.phone, c.email
     FROM customer_sessions cs
     JOIN customers c ON c.id = cs.customer_id
     WHERE cs.token_hash = ? AND cs.expires_at > datetime('now')
     LIMIT 1`
  )
    .bind(tokenHash)
    .first<AuthenticatedCustomer>();

  return row ?? null;
}

