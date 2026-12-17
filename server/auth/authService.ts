import crypto from 'node:crypto';
import type Database from 'better-sqlite3-multiple-ciphers';

export type StaffRole = 'master_tech' | 'admin' | 'caja' | 'mozo' | 'barra';

export interface AuthUserPayload {
  id: string;
  name: string;
  role: StaffRole;
  jti: string;
  exp: number;
}

export const AUTH_COOKIE_NAME = 'gastro_session';

// Secreto HMAC en RAM por ciclo de bóveda (si no hay AUTH_SECRET fijo en entorno)
// Al regenerarse al sellar/reabrir la bóveda, invalida cualquier token previo automáticamente.
let runtimeEphemeralSecret: string | null = null;

export function resetAuthSecretInMemory(): void {
  runtimeEphemeralSecret = crypto.randomBytes(32).toString('hex');
}

function getAuthSecret(): string {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length >= 16) {
    return process.env.AUTH_SECRET.trim();
  }
  if (!runtimeEphemeralSecret) {
    runtimeEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return runtimeEphemeralSecret;
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(pin, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signToken(user: { id: string; name: string; role: StaffRole }, ttlSeconds = 12 * 3600): {
  token: string;
  jti: string;
  exp: number;
} {
  const jti = crypto.randomBytes(16).toString('hex');
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload: AuthUserPayload = {
    id: user.id,
    name: user.name,
    role: user.role,
    jti,
    exp
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', getAuthSecret())
    .update(encodedPayload)
    .digest();
  return {
    token: `${encodedPayload}.${base64UrlEncode(signature)}`,
    jti,
    exp
  };
}

export function verifyToken(token: string): AuthUserPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getAuthSecret())
      .update(encodedPayload)
      .digest();
    const expectedEncoded = base64UrlEncode(expectedSig);
    const bufA = Buffer.from(encodedSig, 'utf8');
    const bufB = Buffer.from(expectedEncoded, 'utf8');
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return null;
    }

    const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as AuthUserPayload;
    if (!parsed || !parsed.id || !parsed.role || !parsed.jti || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function verifyActiveSessionToken(db: Database.Database, token: string): AuthUserPayload | null {
  const payload = verifyToken(token);
  if (!payload) return null;
  try {
    const row = db
      .prepare('SELECT jti, revoked_at, expires_at FROM auth_sessions WHERE jti = ?')
      .get(payload.jti) as { jti: string; revoked_at: string | null; expires_at: number } | undefined;
    if (!row || row.revoked_at !== null) return null;
    if (row.expires_at < Math.floor(Date.now() / 1000)) return null;
    db.prepare('UPDATE auth_sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE jti = ?').run(payload.jti);
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const key = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildSessionCookieHeader(token: string, maxAgeSeconds: number, isSecure: boolean): string {
  const secureFlag = isSecure ? '; Secure' : '';
  return `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secureFlag}`;
}

export function buildClearSessionCookieHeader(isSecure: boolean): string {
  const secureFlag = isSecure ? '; Secure' : '';
  return `${AUTH_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureFlag}`;
}
