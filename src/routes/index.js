'use strict';

const express = require('express');
const { createPublicRouter } = require('./public');
const { createAdminRouter } = require('./admin');

/**
 * Router raíz de la API (/api).
 */
function createApiRouter({ healthController, boardsController, adminController, requireAdminPin }) {
  const router = express.Router();

  router.use(createPublicRouter({ healthController, boardsController }));
  router.use('/admin', createAdminRouter({ adminController, requireAdminPin }));

  return router;
}

module.exports = { createApiRouter };
