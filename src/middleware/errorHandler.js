'use strict';

const { AppError } = require('../errors/AppError');

function notFound(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Ruta no encontrada: ${req.method} ${req.originalUrl}`,
    },
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Error interno del servidor.';
  let details = null;

  if (error instanceof AppError) {
    status = error.status;
    code = error.code;
    message = error.message;
    details = error.details;
  } else if (
    error &&
    (error.type === 'entity.parse.failed' || (error instanceof SyntaxError && error.status === 400))
  ) {
    status = 400;
    code = 'INVALID_JSON';
    message = 'El cuerpo de la petición no es JSON válido.';
  } else if (error && error.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'El cuerpo de la petición es demasiado grande.';
  }

  if (status >= 500) {
    console.error('[error]', error && error.stack ? error.stack : error);
  }

  res.status(status).json({
    error: {
      code,
      message,
      ...(details && typeof details === 'object' ? details : {}),
    },
  });
}

module.exports = { notFound, errorHandler };
