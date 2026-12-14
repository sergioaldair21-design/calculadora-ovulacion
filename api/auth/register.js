import { metric } from '@vercel/functions';
import { ensureSchema } from '../../lib/db.js';
import {
  buildSessionCookie,
  createSession,
  hashPassword,
  isValidEmail,
  jsonResponse,
  normalizeEmail,
} from '../../lib/auth.js';

export async function POST(request) {
  const startedAt = performance.now();

  try {
    let body;
    try {
      body = await request.json();
    } catch {
      metric('auth.register', 1, { outcome: 'invalid_json' });
      return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
    }

    const email = normalizeEmail(body?.email);
    const password = typeof body?.password === 'string' ? body.password : '';
    const name = typeof body?.name === 'string' ? body.name.trim() : '';

    if (!isValidEmail(email)) {
      metric('auth.register', 1, { outcome: 'validation_error' });
      return jsonResponse(
        { error: 'Ingresa un correo electrónico válido.' },
        400
      );
    }

    if (password.length < 6) {
      metric('auth.register', 1, { outcome: 'validation_error' });
      return jsonResponse(
        { error: 'La contraseña debe tener al menos 6 caracteres.' },
        400
      );
    }

    if (name.length > 100) {
      metric('auth.register', 1, { outcome: 'validation_error' });
      return jsonResponse(
        { error: 'El nombre no puede superar los 100 caracteres.' },
        400
      );
    }

    const sql = await ensureSchema();
    const passwordHash = hashPassword(password);

    let user;
    try {
      const rows = await sql`
        INSERT INTO users (email, name, password_hash)
        VALUES (${email}, ${name || null}, ${passwordHash})
        RETURNING id, email, name
      `;
      user = rows[0];
    } catch (err) {
      if (err?.code === '23505') {
        metric('auth.register', 1, { outcome: 'duplicate_email' });
        return jsonResponse(
          { error: 'Ya existe una cuenta registrada con ese correo electrónico.' },
          409
        );
      }
      throw err;
    }

    const token = await createSession(sql, user.id);
    metric('auth.register', 1, { outcome: 'success' });

    return jsonResponse({ user }, 201, {
      'Set-Cookie': buildSessionCookie(token, request),
    });
  } catch (error) {
    console.error('Error en POST /api/auth/register:', error);
    metric('auth.register', 1, { outcome: 'error' });
    return jsonResponse(
      { error: 'No se pudo completar el registro. Verifica la base de datos.' },
      500
    );
  } finally {
    metric('auth.register.duration_ms', performance.now() - startedAt);
  }
}
