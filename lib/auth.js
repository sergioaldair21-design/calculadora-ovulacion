import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { ensureSchema, getSql } from './db.js';

const SESSION_COOKIE_NAME = 'ov_session';
const SESSION_MAX_AGE_SECONDS = 2592000; // 30 days
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isValidEmail(email) {
  return EMAIL_REGEX.test(normalizeEmail(email));
}

export function hashPassword(password) {
  const saltHex = randomBytes(16).toString('hex');
  const derivedHex = scryptSync(password, saltHex, 64).toString('hex');
  return `scrypt:${saltHex}:${derivedHex}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, saltHex, storedHex] = parts;
  if (!saltHex || !storedHex) {
    return false;
  }
  try {
    const derived = scryptSync(password, saltHex, 64);
    const storedBuf = Buffer.from(storedHex, 'hex');
    if (derived.length !== storedBuf.length) {
      return false;
    }
    return timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function hashToken(rawToken) {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookies(request) {
  const cookieHeader = request?.headers?.get?.('cookie') || '';
  const cookies = {};
  if (!cookieHeader) {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function isSecureRequest(request) {
  const url = request?.url || '';
  const proto = request?.headers?.get?.('x-forwarded-proto') || '';
  return url.startsWith('https://') || proto.split(',')[0].trim() === 'https';
}

export function buildSessionCookie(
  token,
  request,
  maxAgeSeconds = SESSION_MAX_AGE_SECONDS
) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(request)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearSessionCookie(request) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (isSecureRequest(request)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export async function createSession(sql, userId) {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();

  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${tokenHash}, ${userId}, ${expiresAt})
  `;

  return rawToken;
}

export async function deleteSession(sql, rawToken) {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
}

export async function getAuthenticatedUser(request) {
  const cookies = parseCookies(request);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    return null;
  }

  await ensureSchema();
  const sql = getSql();
  const tokenHash = hashToken(rawToken);

  const rows = await sql`
    SELECT u.id, u.email, u.name
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > NOW()
    LIMIT 1
  `;

  if (!rows || rows.length === 0) {
    return null;
  }

  return rows[0];
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export { SESSION_COOKIE_NAME };
