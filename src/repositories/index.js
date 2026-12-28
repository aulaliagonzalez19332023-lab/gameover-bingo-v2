'use strict';

const { createJsonRepositories } = require('./json/jsonRepositories');
const { createPostgresRepositories } = require('./postgres/postgresRepositories');

/**
 * Fábrica de repositorios. El controlador y el servicio no saben qué motor
 * hay detrás: si existe DATABASE_URL se usa PostgreSQL; si no, archivo JSON.
 *
 * @returns {Promise<{
 *   driver: 'json' | 'postgres',
 *   settings: object,
 *   boards: object,
 *   withTransaction: (task: Function) => Promise<any>,
 *   close: () => Promise<void>
 * }>}
 */
async function createRepositories(config, logger = console) {
  if (config.databaseUrl) {
    return createPostgresRepositories(config, logger);
  }
  return createJsonRepositories(config);
}

module.exports = { createRepositories };
