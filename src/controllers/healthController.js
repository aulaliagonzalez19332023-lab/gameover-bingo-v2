'use strict';

function createHealthController({ storage = 'json' } = {}) {
  return {
    health(req, res) {
      res.json({
        status: 'ok',
        service: 'gameover-bingo-v2',
        storage,
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
      });
    },
  };
}

module.exports = { createHealthController };
