'use strict';

const { AppError } = require('../errors/AppError');
const { STATUSES } = require('../config/constants');
const { generateBoards } = require('./boardGenerator');
const { normalizePrice, calculateTotal } = require('./pricing');

function countByStatus(boards) {
  const counts = { available: 0, reserved: 0, sold: 0, total: boards.length };
  for (const board of boards) {
    if (Object.prototype.hasOwnProperty.call(counts, board.status)) {
      counts[board.status] += 1;
    }
  }
  return counts;
}

function toPublicBoard(board) {
  return {
    id: board.id,
    numbers: board.numbers,
    status: board.status,
    updatedAt: board.updatedAt,
  };
}

/**
 * Lógica de negocio del bingo.
 * Todo acceso a datos pasa por los repositorios inyectados.
 */
function createBoardService({
  repositories,
  boardCount,
  defaultPrice,
  defaultCurrency,
}) {
  const settingsRepo = repositories.settings;
  const boardsRepo = repositories.boards;
  const withTransaction = repositories.withTransaction;

  /**
   * Deja el almacén listo: configuración por defecto y tablas generadas.
   * Es idempotente; no sobrescribe precios ni estados existentes.
   */
  async function initialize() {
    await withTransaction(async (tx) => {
      await tx.settings.ensureDefaults({
        pricePerBoard: defaultPrice,
        currency: defaultCurrency,
        round: 1,
      });
      const existing = await tx.boards.count();
      if (existing === 0) {
        await tx.boards.createMany(generateBoards(boardCount));
      }
    });
  }

  /**
   * Lee el precio desde la persistencia y devuelve las tablas con su estado.
   */
  async function listBoards() {
    const [settings, boards] = await Promise.all([settingsRepo.get(), boardsRepo.list()]);
    if (!settings) {
      throw new AppError(500, 'STORE_NOT_INITIALIZED', 'El almacén de datos no está inicializado.');
    }
    return {
      boards: boards.map(toPublicBoard),
      pricePerBoard: settings.pricePerBoard,
      currency: settings.currency,
      round: settings.round,
      counts: countByStatus(boards),
      updatedAt: settings.updatedAt,
    };
  }

  /**
   * Reserva las tablas solicitadas de forma atómica.
   * - Valida que todas existan (400 si falta alguna).
   * - Si alguna está reserved o sold, no reserva ninguna y lanza 409 con los IDs ocupados.
   * - El total se calcula en el servidor con el precio leído de la persistencia.
   */
  async function selectBoards(requestedIds) {
    return withTransaction(async (tx) => {
      const settings = await tx.settings.get();
      if (!settings) {
        throw new AppError(500, 'STORE_NOT_INITIALIZED', 'El almacén de datos no está inicializado.');
      }

      const found = await tx.boards.getByIds(requestedIds);
      const foundIds = new Set(found.map((board) => board.id));
      const unknownIds = requestedIds.filter((id) => !foundIds.has(id));
      if (unknownIds.length > 0) {
        throw new AppError(400, 'UNKNOWN_BOARDS', 'Algunas tablas no existen.', { unknownIds });
      }

      const { reserved, conflicts } = await tx.boards.reserve(requestedIds);
      if (conflicts.length > 0) {
        throw new AppError(
          409,
          'BOARD_CONFLICT',
          'Una o más tablas ya no están disponibles. No se reservó ninguna.',
          {
            occupiedIds: conflicts.map((item) => item.id),
            conflicts: conflicts.map((item) => ({ id: item.id, status: item.status })),
          }
        );
      }

      const quantity = reserved.length;
      const total = calculateTotal(settings.pricePerBoard, quantity);

      return {
        selectedIds: reserved.map((board) => board.id),
        quantity,
        unitPrice: settings.pricePerBoard,
        total,
        currency: settings.currency,
        round: settings.round,
        status: 'reserved',
      };
    });
  }

  async function updatePrice(rawPrice) {
    const price = normalizePrice(rawPrice);
    const settings = await withTransaction((tx) => tx.settings.updatePrice(price));
    return {
      pricePerBoard: settings.pricePerBoard,
      currency: settings.currency,
      round: settings.round,
      updatedAt: settings.updatedAt,
    };
  }

  async function updateBoardsStatus(requestedIds, rawStatus) {
    const status = typeof rawStatus === 'string' ? rawStatus.trim() : '';
    if (!STATUSES.includes(status)) {
      throw new AppError(
        400,
        'INVALID_STATUS',
        `Estado inválido. Usa uno de: ${STATUSES.join(', ')}.`
      );
    }

    return withTransaction(async (tx) => {
      const found = await tx.boards.getByIds(requestedIds);
      const foundIds = new Set(found.map((board) => board.id));
      const unknownIds = requestedIds.filter((id) => !foundIds.has(id));
      if (unknownIds.length > 0) {
        throw new AppError(400, 'UNKNOWN_BOARDS', 'Algunas tablas no existen.', { unknownIds });
      }

      await tx.boards.setStatus(requestedIds, status);
      const boards = await tx.boards.list();
      const updatedById = new Map(boards.map((board) => [board.id, board]));

      return {
        status,
        updated: requestedIds.map((id) => ({
          id,
          status: updatedById.get(id).status,
          updatedAt: updatedById.get(id).updatedAt,
        })),
        counts: countByStatus(boards),
      };
    });
  }

  /**
   * Reinicia la ronda: todas las tablas vuelven a available y la ronda sube 1.
   * El precio configurado se conserva.
   */
  async function resetRound() {
    return withTransaction(async (tx) => {
      const settings = await tx.settings.incrementRound();
      await tx.boards.resetAll();
      const boards = await tx.boards.list();
      return {
        round: settings.round,
        pricePerBoard: settings.pricePerBoard,
        currency: settings.currency,
        counts: countByStatus(boards),
      };
    });
  }

  /**
   * Datos de verificación para el panel de administración.
   */
  async function getAdminSummary() {
    const settings = await settingsRepo.get();
    if (!settings) {
      throw new AppError(500, 'STORE_NOT_INITIALIZED', 'El almacén de datos no está inicializado.');
    }
    return {
      ok: true,
      pricePerBoard: settings.pricePerBoard,
      currency: settings.currency,
      round: settings.round,
      updatedAt: settings.updatedAt,
    };
  }

  return {
    initialize,
    listBoards,
    selectBoards,
    updatePrice,
    updateBoardsStatus,
    resetRound,
    getAdminSummary,
  };
}

module.exports = { createBoardService, countByStatus };
