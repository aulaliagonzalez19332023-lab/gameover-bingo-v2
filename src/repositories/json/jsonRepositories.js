'use strict';

const { JsonFileStore } = require('./jsonFileStore');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Repositorios sobre archivo JSON.
 *
 * Contrato (compartido con la implementación PostgreSQL):
 *   settings.get() / ensureDefaults(defaults) / updatePrice(price) / incrementRound()
 *   boards.list() / count() / getByIds(ids) / createMany(boards) /
 *          reserve(ids) / setStatus(ids, status) / resetAll()
 *   withTransaction(async (tx) => ...)  // tx = { settings, boards }
 *
 * `withTransaction` mantiene el bloqueo en proceso, lee el documento del disco,
 * aplica los cambios sobre la copia de trabajo y solo escribe (de forma atómica)
 * si hubo cambios y la tarea terminó sin errores. Si la tarea lanza un error,
 * no se escribe nada: equivale a un rollback.
 */
function createJsonRepositories(config) {
  const store = new JsonFileStore(config.dataFile);

  function buildHandle(document, markDirty) {
    const settings = {
      async get() {
        return document.settings ? clone(document.settings) : null;
      },

      async ensureDefaults(defaults) {
        if (!document.settings) {
          document.settings = {
            pricePerBoard: defaults.pricePerBoard,
            currency: defaults.currency,
            round: defaults.round ?? 1,
            updatedAt: new Date().toISOString(),
          };
          markDirty();
        }
        return clone(document.settings);
      },

      async updatePrice(price) {
        if (!document.settings) {
          throw new Error('Almacén no inicializado: falta la configuración de precios.');
        }
        document.settings.pricePerBoard = price;
        document.settings.updatedAt = new Date().toISOString();
        markDirty();
        return clone(document.settings);
      },

      async incrementRound() {
        if (!document.settings) {
          throw new Error('Almacén no inicializado: falta la configuración de precios.');
        }
        document.settings.round += 1;
        document.settings.updatedAt = new Date().toISOString();
        markDirty();
        return clone(document.settings);
      },
    };

    const boards = {
      async list() {
        return document.boards
          .slice()
          .sort((a, b) => a.position - b.position)
          .map(clone);
      },

      async count() {
        return document.boards.length;
      },

      async getByIds(ids) {
        const wanted = new Set(ids);
        return document.boards.filter((board) => wanted.has(board.id)).map(clone);
      },

      async createMany(newBoards) {
        const existing = new Set(document.boards.map((board) => board.id));
        const now = new Date().toISOString();
        let created = 0;
        for (const board of newBoards) {
          if (existing.has(board.id)) continue;
          document.boards.push({
            id: board.id,
            position: board.position,
            numbers: board.numbers,
            status: 'available',
            updatedAt: now,
          });
          existing.add(board.id);
          created += 1;
        }
        if (created > 0) markDirty();
        return created;
      },

      async reserve(requestedIds) {
        const byId = new Map(document.boards.map((board) => [board.id, board]));
        const conflicts = [];
        const reserved = [];

        for (const id of requestedIds) {
          const board = byId.get(id);
          if (!board) continue; // los IDs desconocidos se validan antes en el servicio
          if (board.status !== 'available') {
            conflicts.push({ id: board.id, status: board.status });
            continue;
          }
          reserved.push(board);
        }

        // Todo o nada: si alguna tabla está ocupada no se reserva ninguna.
        if (conflicts.length > 0) {
          return { reserved: [], conflicts };
        }

        const now = new Date().toISOString();
        for (const board of reserved) {
          board.status = 'reserved';
          board.updatedAt = now;
        }
        if (reserved.length > 0) markDirty();
        return { reserved: reserved.map(clone), conflicts: [] };
      },

      async setStatus(requestedIds, status) {
        const byId = new Map(document.boards.map((board) => [board.id, board]));
        const now = new Date().toISOString();
        const updated = [];
        for (const id of requestedIds) {
          const board = byId.get(id);
          if (!board) continue;
          board.status = status;
          board.updatedAt = now;
          updated.push(clone(board));
        }
        if (updated.length > 0) markDirty();
        return updated;
      },

      async resetAll() {
        const now = new Date().toISOString();
        let changed = 0;
        for (const board of document.boards) {
          if (board.status !== 'available') {
            board.status = 'available';
            board.updatedAt = now;
            changed += 1;
          }
        }
        if (changed > 0) markDirty();
        return changed;
      },
    };

    return { settings, boards };
  }

  async function withTransaction(task) {
    return store.runExclusive(async () => {
      const document = await store.readDocument();
      let dirty = false;
      const tx = buildHandle(document, () => {
        dirty = true;
      });
      const result = await task(tx);
      if (dirty) {
        await store.writeDocument(document);
      }
      return result;
    });
  }

  // ---------------------------------------------------------------------------
  // Repositorios de nivel gestor:
  // las lecturas van directas al disco; las escrituras usan una transacción.
  // ---------------------------------------------------------------------------
  const settings = {
    async get() {
      const document = await store.readDocument();
      return document.settings ? clone(document.settings) : null;
    },
    ensureDefaults(defaults) {
      return withTransaction((tx) => tx.settings.ensureDefaults(defaults));
    },
    updatePrice(price) {
      return withTransaction((tx) => tx.settings.updatePrice(price));
    },
    incrementRound() {
      return withTransaction((tx) => tx.settings.incrementRound());
    },
  };

  const boards = {
    async list() {
      const document = await store.readDocument();
      return document.boards
        .slice()
        .sort((a, b) => a.position - b.position)
        .map(clone);
    },
    async count() {
      const document = await store.readDocument();
      return document.boards.length;
    },
    async getByIds(ids) {
      const document = await store.readDocument();
      const wanted = new Set(ids);
      return document.boards.filter((board) => wanted.has(board.id)).map(clone);
    },
    createMany(newBoards) {
      return withTransaction((tx) => tx.boards.createMany(newBoards));
    },
    reserve(ids) {
      return withTransaction((tx) => tx.boards.reserve(ids));
    },
    setStatus(ids, status) {
      return withTransaction((tx) => tx.boards.setStatus(ids, status));
    },
    resetAll() {
      return withTransaction((tx) => tx.boards.resetAll());
    },
  };

  return {
    driver: 'json',
    settings,
    boards,
    withTransaction,
    async close() {},
  };
}

module.exports = { createJsonRepositories };
