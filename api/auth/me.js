import { metric } from '@vercel/functions';
import { getAuthenticatedUser, jsonResponse } from '../../lib/auth.js';

export async function GET(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      metric('auth.session_check', 1, { outcome: 'anonymous' });
      return jsonResponse({ authenticated: false, user: null }, 200);
    }

    metric('auth.session_check', 1, { outcome: 'authenticated' });
    return jsonResponse({ authenticated: true, user }, 200);
  } catch (error) {
    console.error('Error en GET /api/auth/me:', error);
    metric('auth.session_check', 1, { outcome: 'error' });
    return jsonResponse(
      {
        authenticated: false,
        user: null,
        error: 'No se pudo verificar la sesión.',
      },
      500
    );
  }
}
