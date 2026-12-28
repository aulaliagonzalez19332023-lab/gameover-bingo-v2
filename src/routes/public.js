'use strict';

const express = require('express');
const { asyncHandler } = require('../utils/asyncHandler');

/**
 * Rutas públicas bajo /api.
 */
function createPublicRouter({ healthController, boardsController }) {
  const router = express.Router();

  router.get('/health', asyncHandler(healthController.health));
  router.get('/boards', asyncHandler(boardsController.list));
  router.post('/boards/select', asyncHandler(boardsController.select));

  return router;
}

module.exports = { createPublicRouter };
