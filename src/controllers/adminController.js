'use strict';

const { AppError } = require('../errors/AppError');
const { parseBoardIds } = require('../utils/validation');

function createAdminController(boardService) {
  async function verify(req, res) {
    const result = await boardService.getAdminSummary();
    res.json(result);
  }

  async function updatePrice(req, res) {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.pricePerBoard === undefined) {
      throw new AppError(400, 'INVALID_PRICE', 'Falta el campo pricePerBoard en el cuerpo JSON.');
    }
    const result = await boardService.updatePrice(body.pricePerBoard);
    res.json(result);
  }

  async function updateStatus(req, res) {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new AppError(400, 'INVALID_BODY', 'El cuerpo debe ser un objeto JSON.');
    }

    if (body.action === 'reset') {
      const result = await boardService.resetRound();
      res.json(result);
      return;
    }

    if (body.action !== undefined) {
      throw new AppError(
        400,
        'INVALID_ACTION',
        'Acción inválida. Usa action: "reset" o envía boardIds y status.'
      );
    }

    const ids = parseBoardIds(body.boardIds);
    const result = await boardService.updateBoardsStatus(ids, body.status);
    res.json(result);
  }

  return { verify, updatePrice, updateStatus };
}

module.exports = { createAdminController };
