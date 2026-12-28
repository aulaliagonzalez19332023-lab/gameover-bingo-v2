'use strict';

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { notFound, errorHandler } = require('./middleware/errorHandler');

function createApp({ config, apiRouter }) {
  const app = express();

  app.disable('x-powered-by');

  // Cabeceras de seguridad. La CSP solo permite recursos propios (sin inline),
  // así que el frontend vive en public/ sin scripts ni estilos embebidos.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          fontSrc: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'"],
          connectSrc: ["'self'"],
          // Evita que el navegador fuerce HTTPS en desarrollo local (http://localhost).
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  // CORS solo si CORS_ORIGIN está definido en el entorno.
  if (config.corsOrigins) {
    app.use(
      cors({
        origin: config.corsOrigins,
        methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'X-Admin-PIN'],
      })
    );
  }

  app.use(express.json({ limit: '32kb' }));

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir, { index: 'index.html' }));

  app.use('/api', apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
