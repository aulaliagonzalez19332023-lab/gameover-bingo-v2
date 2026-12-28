'use strict';

const { AppError } = require('../errors/AppError');
const { MAX_SELECTION } = require('../config/constants');

const BOARD_ID_PATTERN = /^\d{3}$/;

/**
 * Valida y normaliza una lista de IDs de tabla recibida desde el cliente.
 * Acepta strings ("001") o enteros (1 -> "001"), elimina duplicados y
 * conserva el orden de la petición.
 */
function parseBoardIds(rawIds) {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new AppError(
      400,
      'INVALID_BOARD_IDS',
      'boardIds debe ser un arreglo con al menos un ID de tabla.'
    );
  }
  if (rawIds.length > MAX_SELECTION) {
    throw new AppError(
      400,
      'INVALID_BOARD_IDS',
      `No se pueden procesar más de ${MAX_SELECTION} tablas por petición.`
    );
  }

  const ids = [];
  const seen = new Set();
  for (const rawId of rawIds) {
    const id = typeof rawId === 'number' ? String(rawId).padStart(3, '0') : String(rawId ?? '').trim();
    if (!BOARD_ID_PATTERN.test(id)) {
      throw new AppError(400, 'INVALID_BOARD_IDS', 'Cada ID de tabla debe tener el formato "001".');
    }
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

module.exports = { parseBoardIds };
