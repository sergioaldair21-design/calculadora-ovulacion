const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validates that a string is a real calendar date in YYYY-MM-DD format.
 */
export function isIsoDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return false;
  }
  const [year, month, day] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Adds integer days to a YYYY-MM-DD date string using UTC to avoid timezone shifts.
 */
export function addDaysIso(isoDate, deltaDays) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes key ovulation, fertile window, and next period dates.
 */
export function computeCycleDates({
  last_period_date,
  cycle_length,
  luteal_phase,
}) {
  const ovulationDayInCycle = cycle_length - luteal_phase;
  const ovulation_date = addDaysIso(last_period_date, ovulationDayInCycle);
  const fertile_start = addDaysIso(ovulation_date, -5);
  const fertile_end = addDaysIso(ovulation_date, 1);
  const next_period_date = addDaysIso(last_period_date, cycle_length);

  return {
    ovulation_date,
    fertile_start,
    fertile_end,
    next_period_date,
  };
}

/**
 * Validates and normalizes an incoming person + cycle record payload.
 */
export function validateRecordPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Datos de registro inválidos.' };
  }

  const person_name =
    typeof body.person_name === 'string' ? body.person_name.trim() : '';
  if (!person_name || person_name.length > 120) {
    return {
      ok: false,
      error: 'El nombre de la persona es obligatorio (máximo 120 caracteres).',
    };
  }

  const rawEmail =
    typeof body.person_email === 'string' ? body.person_email.trim().toLowerCase() : '';
  if (rawEmail && !EMAIL_REGEX.test(rawEmail)) {
    return {
      ok: false,
      error: 'El correo electrónico de la persona no es válido.',
    };
  }

  const last_period_date =
    typeof body.last_period_date === 'string' ? body.last_period_date.trim() : '';
  if (!isIsoDate(last_period_date)) {
    return {
      ok: false,
      error: 'La fecha de última regla debe tener formato YYYY-MM-DD válido.',
    };
  }

  const cycle_length = Number(body.cycle_length);
  if (!Number.isInteger(cycle_length) || cycle_length < 21 || cycle_length > 45) {
    return {
      ok: false,
      error: 'La duración del ciclo debe ser un entero entre 21 y 45 días.',
    };
  }

  const period_duration = Number(body.period_duration);
  if (!Number.isInteger(period_duration) || period_duration < 2 || period_duration > 10) {
    return {
      ok: false,
      error: 'La duración de la menstruación debe ser un entero entre 2 y 10 días.',
    };
  }

  const luteal_phase = Number(body.luteal_phase);
  if (!Number.isInteger(luteal_phase) || luteal_phase < 10 || luteal_phase > 16) {
    return {
      ok: false,
      error: 'La fase lútea debe ser un entero entre 10 y 16 días.',
    };
  }

  const cycle_regularity = body.cycle_regularity;
  if (cycle_regularity !== 'regular' && cycle_regularity !== 'irregular') {
    return {
      ok: false,
      error: 'La regularidad del ciclo debe ser "regular" o "irregular".',
    };
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (notes.length > 1000) {
    return {
      ok: false,
      error: 'Las notas no pueden superar los 1000 caracteres.',
    };
  }

  return {
    ok: true,
    value: {
      person_name,
      person_email: rawEmail || null,
      last_period_date,
      cycle_length,
      period_duration,
      luteal_phase,
      cycle_regularity,
      notes,
    },
  };
}
