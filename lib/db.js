import { neon } from '@neondatabase/serverless';

let _sql = null;
let _schemaPromise = null;

/**
 * Returns a lazily initialized Neon SQL client.
 * Avoids throwing during build-time module evaluation when env vars are absent.
 */
export function getSql() {
  if (_sql) {
    return _sql;
  }

  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL no está configurada en Vercel.');
  }

  _sql = neon(connectionString);
  return _sql;
}

/**
 * Idempotently initializes the database schema once per function instance.
 * Resets the cached promise on failure so transient connection issues can retry.
 */
export async function ensureSchema() {
  if (_schemaPromise) {
    return _schemaPromise;
  }

  _schemaPromise = (async () => {
    const sql = getSql();

    await sql`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS ovulation_records (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        person_name TEXT NOT NULL,
        person_email TEXT,
        last_period_date DATE NOT NULL,
        cycle_length INTEGER NOT NULL CHECK (cycle_length BETWEEN 21 AND 45),
        period_duration INTEGER NOT NULL CHECK (period_duration BETWEEN 2 AND 10),
        luteal_phase INTEGER NOT NULL CHECK (luteal_phase BETWEEN 10 AND 16),
        cycle_regularity TEXT NOT NULL CHECK (cycle_regularity IN ('regular', 'irregular')),
        ovulation_date DATE NOT NULL,
        fertile_start DATE NOT NULL,
        fertile_end DATE NOT NULL,
        next_period_date DATE NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_ovulation_records_user_id
      ON ovulation_records(user_id, updated_at DESC)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id
      ON sessions(user_id)
    `;

    return sql;
  })().catch((error) => {
    _schemaPromise = null;
    throw error;
  });

  return _schemaPromise;
}
