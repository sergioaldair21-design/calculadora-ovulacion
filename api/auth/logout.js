import { metric } from '@vercel/functions';
import { ensureSchema } from '../../lib/db.js';
import {
  clearSessionCookie,
  deleteSession,
  jsonResponse,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../../lib/auth.js';

export async function POST(request) {
  try {
    const cookies = parseCookies(request);
    const rawToken = cookies[SESSION_COOKIE_NAME];

    if (rawToken) {
      const sql = await ensureSchema();
      await deleteSession(sql, rawToken);
    }

    metric('auth.logout', 1, { outcome: 'success' });
    return jsonResponse({ ok: true }, 200, {
      'Set-Cookie': clearSessionCookie(request),
    });
  } catch (error) {
    console.error('Error en POST /api/auth/logout:', error);
    metric('auth.logout', 1, { outcome: 'error' });
    return jsonResponse({ ok: true }, 200, {
      'Set-Cookie': clearSessionCookie(request),
    });
  }
}
