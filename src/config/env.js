'use strict';

require('dotenv').config();

const path = require('path');
const { DEFAULT_PRICE, DEFAULT_CURRENCY, MAX_PRICE } = require('./constants');

function invalid(message) {
  return new Error(`Configuración inválida: ${message}`);
}

function parsePort(raw) {
  if (raw === undefined || raw === '') return 3000;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw invalid('PORT debe ser un entero entre 1 y 65535.');
  }
  return port;
}

function parseAdminPin(raw) {
  const pin = typeof raw === 'string' ? raw.trim() : '';
  if (pin.length < 4) {
    throw invalid(
      'ADMIN_PIN es obligatorio y debe tener al menos 4 caracteres. Defínelo en .env (mira .env.example).'
    );
  }
  if (pin.length > 200) {
    throw invalid('ADMIN_PIN es demasiado largo (máximo 200 caracteres).');
  }
  return pin;
}

function parseDatabaseUrl(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch (error) {
    parsed = null;
  }
  if (
    !parsed ||
    (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') ||
    !parsed.hostname
  ) {
    throw invalid('DATABASE_URL debe ser una URL válida de PostgreSQL (postgres:// o postgresql://).');
  }
  return value;
}

/**
 * DATABASE_SSL es opcional:
 * - true  -> usar SSL
 * - false -> no usar SSL
 * - vacío -> automático (SSL si el host no es local o si la URL trae sslmode)
 */
function parseDatabaseSsl(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'si', 'sí'].includes(value)) return true;
  if (['0', 'false', 'no'].includes(value)) return false;
  throw invalid('DATABASE_SSL debe ser true o false (o quedar vacío para modo automático).');
}

function parseCorsOrigins(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return null;
  const origins = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return origins.length > 0 ? origins : null;
}

function parseDefaultPrice(raw) {
  if (raw === undefined || raw === '') return DEFAULT_PRICE;
  const price = Number(raw);
  if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE) {
    throw invalid(`DEFAULT_PRICE debe ser un número mayor que 0 y no mayor que ${MAX_PRICE}.`);
  }
  return Math.round(price * 100) / 100;
}

function parseCurrency(raw) {
  const value = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!value) return DEFAULT_CURRENCY;
  if (!/^[A-Z]{3}$/.test(value)) {
    throw invalid('CURRENCY debe ser un código ISO de 3 letras (por ejemplo USD, MXN, EUR).');
  }
  return value;
}

function loadEnv(env = process.env) {
  const dataFile =
    typeof env.DATA_FILE === 'string' && env.DATA_FILE.trim() !== ''
      ? env.DATA_FILE.trim()
      : 'data/bingo.json';

  const nodeEnv = env.NODE_ENV || 'development';
  const isRender = env.RENDER === 'true' || Boolean(env.RENDER_EXTERNAL_URL);
  const databaseUrl = parseDatabaseUrl(env.DATABASE_URL);

  // En producción (incluido Render, que define NODE_ENV=production) el disco
  // local es efímero o compartido. Nunca se usa JSON como almacén definitivo:
  // el precio y las reservas deben vivir en PostgreSQL.
  if (!databaseUrl && (nodeEnv === 'production' || isRender)) {
    throw invalid(
      'DATABASE_URL es obligatorio en producción y en Render. El disco local es efímero y los datos se perderían al reiniciar. Crea una base PostgreSQL (por ejemplo Render Postgres) y define DATABASE_URL. Para desarrollo local usa NODE_ENV=development.'
    );
  }

  return Object.freeze({
    nodeEnv,
    isRender,
    port: parsePort(env.PORT),
    adminPin: parseAdminPin(env.ADMIN_PIN),
    databaseUrl,
    databaseSsl: parseDatabaseSsl(env.DATABASE_SSL),
    dataFile: path.resolve(process.cwd(), dataFile),
    corsOrigins: parseCorsOrigins(env.CORS_ORIGIN),
    defaultPrice: parseDefaultPrice(env.DEFAULT_PRICE),
    currency: parseCurrency(env.CURRENCY),
  });
}

module.exports = { loadEnv };
