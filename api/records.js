import { metric } from '@vercel/functions';
import { getSql } from '../lib/db.js';
import { getAuthenticatedUser, jsonResponse } from '../lib/auth.js';
import {
  computeCycleDates,
  validateRecordPayload,
} from '../lib/ovulation.js';

const UNAUTHORIZED_MSG = 'Debes iniciar sesión para continuar.';

function parsePositiveId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(request) {
  const startedAt = performance.now();

  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      metric('records.operation', 1, { action: 'list', outcome: 'unauthorized' });
      return jsonResponse({ error: UNAUTHORIZED_MSG }, 401);
    }

    const sql = getSql();
    const records = await sql`
      SELECT
        id,
        person_name,
        person_email,
        TO_CHAR(last_period_date, 'YYYY-MM-DD') AS last_period_date,
        cycle_length,
        period_duration,
        luteal_phase,
        cycle_regularity,
        TO_CHAR(ovulation_date, 'YYYY-MM-DD') AS ovulation_date,
        TO_CHAR(fertile_start, 'YYYY-MM-DD') AS fertile_start,
        TO_CHAR(fertile_end, 'YYYY-MM-DD') AS fertile_end,
        TO_CHAR(next_period_date, 'YYYY-MM-DD') AS next_period_date,
        notes,
        created_at,
        updated_at
      FROM ovulation_records
      WHERE user_id = ${user.id}
      ORDER BY updated_at DESC, id DESC
    `;

    metric('records.operation', 1, { action: 'list', outcome: 'success' });
    return jsonResponse({ records }, 200);
  } catch (error) {
    console.error('Error en GET /api/records:', error);
    metric('records.operation', 1, { action: 'list', outcome: 'error' });
    return jsonResponse({ error: 'No se pudieron cargar los registros.' }, 500);
  } finally {
    metric('records.duration_ms', performance.now() - startedAt, { action: 'list' });
  }
}

export async function POST(request) {
  const startedAt = performance.now();

  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      metric('records.operation', 1, { action: 'create', outcome: 'unauthorized' });
      return jsonResponse({ error: UNAUTHORIZED_MSG }, 401);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      metric('records.operation', 1, { action: 'create', outcome: 'invalid_json' });
      return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
    }

    const validation = validateRecordPayload(body);
    if (!validation.ok) {
      metric('records.operation', 1, { action: 'create', outcome: 'validation_error' });
      return jsonResponse({ error: validation.error }, 400);
    }

    const data = validation.value;
    const dates = computeCycleDates(data);
    const sql = getSql();

    const rows = await sql`
      INSERT INTO ovulation_records (
        user_id,
        person_name,
        person_email,
        last_period_date,
        cycle_length,
        period_duration,
        luteal_phase,
        cycle_regularity,
        ovulation_date,
        fertile_start,
        fertile_end,
        next_period_date,
        notes
      )
      VALUES (
        ${user.id},
        ${data.person_name},
        ${data.person_email},
        ${data.last_period_date},
        ${data.cycle_length},
        ${data.period_duration},
        ${data.luteal_phase},
        ${data.cycle_regularity},
        ${dates.ovulation_date},
        ${dates.fertile_start},
        ${dates.fertile_end},
        ${dates.next_period_date},
        ${data.notes}
      )
      RETURNING
        id,
        person_name,
        person_email,
        TO_CHAR(last_period_date, 'YYYY-MM-DD') AS last_period_date,
        cycle_length,
        period_duration,
        luteal_phase,
        cycle_regularity,
        TO_CHAR(ovulation_date, 'YYYY-MM-DD') AS ovulation_date,
        TO_CHAR(fertile_start, 'YYYY-MM-DD') AS fertile_start,
        TO_CHAR(fertile_end, 'YYYY-MM-DD') AS fertile_end,
        TO_CHAR(next_period_date, 'YYYY-MM-DD') AS next_period_date,
        notes,
        created_at,
        updated_at
    `;

    metric('records.operation', 1, { action: 'create', outcome: 'success' });
    return jsonResponse({ record: rows[0] }, 201);
  } catch (error) {
    console.error('Error en POST /api/records:', error);
    metric('records.operation', 1, { action: 'create', outcome: 'error' });
    return jsonResponse({ error: 'No se pudo guardar el registro.' }, 500);
  } finally {
    metric('records.duration_ms', performance.now() - startedAt, { action: 'create' });
  }
}

export async function PUT(request) {
  const startedAt = performance.now();

  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      metric('records.operation', 1, { action: 'update', outcome: 'unauthorized' });
      return jsonResponse({ error: UNAUTHORIZED_MSG }, 401);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      metric('records.operation', 1, { action: 'update', outcome: 'invalid_json' });
      return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
    }

    const id = parsePositiveId(body?.id);
    if (!id) {
      metric('records.operation', 1, { action: 'update', outcome: 'validation_error' });
      return jsonResponse({ error: 'ID de registro inválido.' }, 400);
    }

    const validation = validateRecordPayload(body);
    if (!validation.ok) {
      metric('records.operation', 1, { action: 'update', outcome: 'validation_error' });
      return jsonResponse({ error: validation.error }, 400);
    }

    const data = validation.value;
    const dates = computeCycleDates(data);
    const sql = getSql();

    const rows = await sql`
      UPDATE ovulation_records
      SET
        person_name = ${data.person_name},
        person_email = ${data.person_email},
        last_period_date = ${data.last_period_date},
        cycle_length = ${data.cycle_length},
        period_duration = ${data.period_duration},
        luteal_phase = ${data.luteal_phase},
        cycle_regularity = ${data.cycle_regularity},
        ovulation_date = ${dates.ovulation_date},
        fertile_start = ${dates.fertile_start},
        fertile_end = ${dates.fertile_end},
        next_period_date = ${dates.next_period_date},
        notes = ${data.notes},
        updated_at = NOW()
      WHERE id = ${id} AND user_id = ${user.id}
      RETURNING
        id,
        person_name,
        person_email,
        TO_CHAR(last_period_date, 'YYYY-MM-DD') AS last_period_date,
        cycle_length,
        period_duration,
        luteal_phase,
        cycle_regularity,
        TO_CHAR(ovulation_date, 'YYYY-MM-DD') AS ovulation_date,
        TO_CHAR(fertile_start, 'YYYY-MM-DD') AS fertile_start,
        TO_CHAR(fertile_end, 'YYYY-MM-DD') AS fertile_end,
        TO_CHAR(next_period_date, 'YYYY-MM-DD') AS next_period_date,
        notes,
        created_at,
        updated_at
    `;

    if (!rows || rows.length === 0) {
      metric('records.operation', 1, { action: 'update', outcome: 'not_found' });
      return jsonResponse({ error: 'Registro no encontrado.' }, 404);
    }

    metric('records.operation', 1, { action: 'update', outcome: 'success' });
    return jsonResponse({ record: rows[0] }, 200);
  } catch (error) {
    console.error('Error en PUT /api/records:', error);
    metric('records.operation', 1, { action: 'update', outcome: 'error' });
    return jsonResponse({ error: 'No se pudo actualizar el registro.' }, 500);
  } finally {
    metric('records.duration_ms', performance.now() - startedAt, { action: 'update' });
  }
}

export async function DELETE(request) {
  const startedAt = performance.now();

  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      metric('records.operation', 1, { action: 'delete', outcome: 'unauthorized' });
      return jsonResponse({ error: UNAUTHORIZED_MSG }, 401);
    }

    const url = new URL(request.url);
    let rawId = url.searchParams.get('id');

    if (!rawId) {
      try {
        const body = await request.json();
        rawId = body?.id;
      } catch {
        rawId = null;
      }
    }

    const id = parsePositiveId(rawId);
    if (!id) {
      metric('records.operation', 1, { action: 'delete', outcome: 'validation_error' });
      return jsonResponse({ error: 'ID de registro inválido.' }, 400);
    }

    const sql = getSql();
    const rows = await sql`
      DELETE FROM ovulation_records
      WHERE id = ${id} AND user_id = ${user.id}
      RETURNING id
    `;

    if (!rows || rows.length === 0) {
      metric('records.operation', 1, { action: 'delete', outcome: 'not_found' });
      return jsonResponse({ error: 'Registro no encontrado.' }, 404);
    }

    metric('records.operation', 1, { action: 'delete', outcome: 'success' });
    return jsonResponse({ ok: true, deletedId: rows[0].id }, 200);
  } catch (error) {
    console.error('Error en DELETE /api/records:', error);
    metric('records.operation', 1, { action: 'delete', outcome: 'error' });
    return jsonResponse({ error: 'No se pudo eliminar el registro.' }, 500);
  } finally {
    metric('records.duration_ms', performance.now() - startedAt, { action: 'delete' });
  }
}
