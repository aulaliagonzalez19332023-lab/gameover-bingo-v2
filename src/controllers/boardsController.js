'use strict';

const { AppError } = require('../errors/AppError');
const { parseBoardIds } = require('../utils/validation');

function createBoardsController(boardService) {
  async function list(req, res) {
    const result = await boardService.listBoards();
    res.json(result);
  }

  async function select(req, res) {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new AppError(400, 'INVALID_BODY', 'El cuerpo debe ser un objeto JSON con boardIds.');
    }
    const ids = parseBoardIds(body.boardIds);
    const result = await boardService.selectBoards(ids);
    res.status(200).json(result);
  }

  return { list, select };
}

module.exports = { createBoardsController };
