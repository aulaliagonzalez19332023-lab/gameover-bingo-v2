'use strict';

const { Pool } = require('pg');

/**
 * Decide si la conexión a PostgreSQL usa SSL.
 * Orden de prioridad:
 *   1. DATABASE_SSL definido en el entorno (true / false).
 *   2. Parámetro sslmode de la URL (disable, require, no-verify, verify-ca, verify-full).
 *   3. Automático: SSL si el host no es local (Render, Neon, Supabase, etc.).
 */
function resolveSslConfig(config) {
  const insecure = { rejectUnauthorized: false };

  if (config.databaseSsl === true) return insecure;
  if (config.databaseSsl === false) return false;

  let url;
  try {
    url = new URL(config.databaseUrl);
  } catch (error) {
    return false;
  }

  const sslmode = (url.searchParams.get('sslmode') || '').trim().toLowerCase();
  if (sslmode === 'disable' || sslmode === 'allow' || sslmode === 'prefer') return false;
  if (['require', 'no-verify', 'verify-ca', 'verify-full'].includes(sslmode)) return insecure;

  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
    return false;
  }
  return insecure;
}

function createPool(config) {
  return new Pool({
    connectionString: config.databaseUrl,
    ssl: resolveSslConfig(config),
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

/**
 * Crea las tablas necesarias si no existen. Es idempotente y seguro con
 * varios procesos arrancando a la vez.
 */
async function ensureSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS bingo_settings (
      id SMALLINT PRIMARY KEY CHECK (id = 1),
      price_per_board NUMERIC(10, 2) NOT NULL CHECK (price_per_board > 0),
      currency VARCHAR(3) NOT NULL,
      round INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS bingo_boards (
      id VARCHAR(12) PRIMARY KEY,
      position INTEGER NOT NULL UNIQUE,
      numbers JSONB NOT NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'reserved', 'sold')),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS bingo_boards_status_idx ON bingo_boards (status);
  `);
}

module.exports = { createPool, ensureSchema, resolveSslConfig };
