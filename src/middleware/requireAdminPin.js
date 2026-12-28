'use strict';

const crypto = require('crypto');
const { AppError } = require('../errors/AppError');

const HEADER_NAME = 'x-admin-pin';

function digest(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

/**
 * Middleware de autenticación de administración.
 * Valida la cabecera X-Admin-PIN contra el PIN del entorno con comparación
 * de tiempo constante (nunca se registra ni se devuelve el PIN).
 */
function createRequireAdminPin({ adminPin }) {
  const expectedDigest = digest(adminPin);

  return function requireAdminPin(req, res, next) {
    const provided = req.get(HEADER_NAME);
    if (!provided) {
      next(new AppError(401, 'ADMIN_AUTH_REQUIRED', 'Falta la cabecera X-Admin-PIN.'));
      return;
    }
    const providedDigest = digest(provided);
    if (!crypto.timingSafeEqual(providedDigest, expectedDigest)) {
      next(new AppError(401, 'ADMIN_AUTH_INVALID', 'PIN de administración incorrecto.'));
      return;
    }
    next();
  };
}

module.exports = { createRequireAdminPin };
