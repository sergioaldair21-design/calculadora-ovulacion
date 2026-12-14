import { metric } from '@vercel/functions';
import { ensureSchema } from '../../lib/db.js';
import {
  buildSessionCookie,
  createSession,
  isValidEmail,
  jsonResponse,
  normalizeEmail,
  verifyPassword,
} from '../../lib/auth.js';

export async function POST(request) {
  const startedAt = performance.now();

  try {
    let body;
    try {
      body = await request.json();
    } catch {
      metric('auth.login', 1, { outcome: 'invalid_json' });
      return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
    }

    const email = normalizeEmail(body?.email);
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!isValidEmail(email) || !password) {
      metric('auth.login', 1, { outcome: 'validation_error' });
      return jsonResponse(
        { error: 'Ingresa tu correo electrónico y contraseña.' },
        400
      );
    }

    const sql = await ensureSchema();
    const rows = await sql`
      SELECT id, email, name, password_hash
      FROM users
      WHERE email = ${email}
      LIMIT 1
    `;

    const found = rows?.[0];
    if (!found || !verifyPassword(password, found.password_hash)) {
      metric('auth.login', 1, { outcome: 'invalid_credentials' });
      return jsonResponse(
        { error: 'Correo o contraseña incorrectos.' },
        401
      );
    }

    const token = await createSession(sql, found.id);
    metric('auth.login', 1, { outcome: 'success' });

    return jsonResponse(
      {
        user: {
          id: found.id,
          email: found.email,
          name: found.name,
        },
      },
      200,
      {
        'Set-Cookie': buildSessionCookie(token, request),
      }
    );
  } catch (error) {
    console.error('Error en POST /api/auth/login:', error);
    metric('auth.login', 1, { outcome: 'error' });
    return jsonResponse(
      { error: 'Error del servidor al iniciar sesión.' },
      500
    );
  } finally {
    metric('auth.login.duration_ms', performance.now() - startedAt);
  }
}
