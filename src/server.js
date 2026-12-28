'use strict';

const { loadEnv } = require('./config/env');
const { BOARD_COUNT } = require('./config/constants');
const { createRepositories } = require('./repositories');
const { createBoardService } = require('./services/boardService');
const { createHealthController } = require('./controllers/healthController');
const { createBoardsController } = require('./controllers/boardsController');
const { createAdminController } = require('./controllers/adminController');
const { createRequireAdminPin } = require('./middleware/requireAdminPin');
const { createApiRouter } = require('./routes');
const { createApp } = require('./app');

async function main() {
  const config = loadEnv(process.env);
  const repositories = await createRepositories(config);

  const boardService = createBoardService({
    repositories,
    boardCount: BOARD_COUNT,
    defaultPrice: config.defaultPrice,
    defaultCurrency: config.currency,
  });
  await boardService.initialize();

  const apiRouter = createApiRouter({
    healthController: createHealthController({ storage: repositories.driver }),
    boardsController: createBoardsController(boardService),
    adminController: createAdminController(boardService),
    requireAdminPin: createRequireAdminPin({ adminPin: config.adminPin }),
  });

  const app = createApp({ config, apiRouter });

  // Escucha en todas las interfaces: Render (y otros hostings) enrutan el
  // tráfico externo al puerto definido en process.env.PORT.
  const server = app.listen(config.port, '0.0.0.0', () => {
    const storage =
      repositories.driver === 'json'
        ? `JSON atómico local (${config.dataFile})`
        : 'PostgreSQL (DATABASE_URL)';
    console.log(`GameOver Bingo v2 escuchando en el puerto ${config.port} (0.0.0.0)`);
    console.log(`Entorno: ${config.nodeEnv}${config.isRender ? ' (Render)' : ''}`);
    console.log(`Persistencia: ${storage}`);
  });

  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n${signal} recibido. Cerrando servidor...`);
    const forceExit = setTimeout(() => process.exit(1), 10000);
    forceExit.unref();
    server.close(async () => {
      try {
        await repositories.close();
      } catch (error) {
        console.error('Error al cerrar la persistencia:', error.message);
      }
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('No se pudo iniciar el servidor:', error.message);
  process.exit(1);
});
