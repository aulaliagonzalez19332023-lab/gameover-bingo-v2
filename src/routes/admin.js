'use strict';

const express = require('express');
const { asyncHandler } = require('../utils/asyncHandler');

/**
 * Rutas de administración bajo /api/admin.
 * Todas pasan por requireAdminPin (cabecera X-Admin-PIN).
 */
function createAdminRouter({ adminController, requireAdminPin }) {
  const router = express.Router();

  router.use(requireAdminPin);

  router.get('/verify', asyncHandler(adminController.verify));
  router.put('/price', asyncHandler(adminController.updatePrice));
  router.post('/boards/status', asyncHandler(adminController.updateStatus));

  return router;
}

module.exports = { createAdminRouter };
