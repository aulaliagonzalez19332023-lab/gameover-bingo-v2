'use strict';

const { createPool, ensureSchema } = require('./postgresPool');

function toIso(value) {
  if (value instanceof Date) return value.toISOString();
  return value ? String(value) : null;
}

function mapSettings(row) {
  return {
    pricePerBoard: Number(row.price_per_board),
    currency: row.currency,
    round: Number(row.round),
    updatedAt: toIso(row.updated_at),
  };
}

function mapBoard(row) {
  return {
    id: row.id,
    position: Number(row.position),
    numbers: row.numbers,
    status: row.status,
    updatedAt: toIso(row.updated_at),
  };
}

/**
 * Repositorios sobre PostgreSQL.
 * Mismo contrato que la implementación JSON (ver jsonRepositories.js).
 *
 * Seguridad ante condiciones de carrera: `withTransaction` abre una transacción
 * real (BEGIN/COMMIT/ROLLBACK) y `boards.reserve` bloquea las filas solicitadas
 * con SELECT ... FOR UPDATE antes de comprobar su estado.
 */
function buildHandle(db) {
  // --- configuración / precios ---
  const getSettings = async () => {
    const result = await db.query('SELECT * FROM bingo_settings WHERE id = 1');
    return result.rows[0] ? mapSettings(result.rows[0]) : null;
  };

  const settings = {
    get: getSettings,

    async ensureDefaults(defaults) {
      await db.query(
        `INSERT INTO bingo_settings (id, price_per_board, currency, round)
         VALUES (1, $1, $2, $3)
         ON CONFLICT (id) DO NOTHING`,
        [defaults.pricePerBoard, defaults.currency, defaults.round ?? 1]
      );
      return getSettings();
    },

    async updatePrice(price) {
      const result = await db.query(
        `UPDATE bingo_settings
         SET price_per_board = $1, updated_at = NOW()
         WHERE id = 1
         RETURNING *`,
        [price]
      );
      if (!result.rows[0]) {
        throw new Error('Almacén no inicializado: falta la configuración de precios.');
      }
      return mapSettings(result.rows[0]);
    },

    async incrementRound() {
      const result = await db.query(
        `UPDATE bingo_settings
         SET round = round + 1, updated_at = NOW()
         WHERE id = 1
         RETURNING *`
      );
      if (!result.rows[0]) {
        throw new Error('Almacén no inicializado: falta la configuración de precios.');
      }
      return mapSettings(result.rows[0]);
    },
  };

  // --- tablas / reservas ---
  const listBoards = async () => {
    const result = await db.query('SELECT * FROM bingo_boards ORDER BY position ASC');
    return result.rows.map(mapBoard);
  };

  const countBoards = async () => {
    const result = await db.query('SELECT COUNT(*)::int AS total FROM bingo_boards');
    return result.rows[0].total;
  };

  const getBoardsByIds = async (ids) => {
    if (ids.length === 0) return [];
    const result = await db.query(
      'SELECT * FROM bingo_boards WHERE id = ANY($1::text[]) ORDER BY position ASC',
      [ids]
    );
    return result.rows.map(mapBoard);
  };

  const boards = {
    list: listBoards,
    count: countBoards,
    getByIds: getBoardsByIds,

    async createMany(newBoards) {
      let created = 0;
      for (const board of newBoards) {
        const result = await db.query(
          `INSERT INTO bingo_boards (id, position, numbers, status)
           VALUES ($1, $2, $3, 'available')
           ON CONFLICT (id) DO NOTHING`,
          [board.id, board.position, JSON.stringify(board.numbers)]
        );
        created += result.rowCount;
      }
      return created;
    },

    async reserve(requestedIds) {
      if (requestedIds.length === 0) return { reserved: [], conflicts: [] };

      // Bloquea las filas solicitadas hasta el final de la transacción.
      // El orden fijo (ORDER BY id) evita interbloqueos entre reservas concurrentes.
      const select = await db.query(
        'SELECT * FROM bingo_boards WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE',
        [requestedIds]
      );
      const byId = new Map(select.rows.map((row) => [row.id, row]));

      const conflicts = [];
      for (const id of requestedIds) {
        const row = byId.get(id);
        if (!row) continue; // los IDs desconocidos se validan antes en el servicio
        if (row.status !== 'available') {
          conflicts.push({ id: row.id, status: row.status });
        }
      }

      // Todo o nada: si alguna tabla está ocupada no se reserva ninguna.
      if (conflicts.length > 0) {
        return { reserved: [], conflicts };
      }

      const update = await db.query(
        `UPDATE bingo_boards
         SET status = 'reserved', updated_at = NOW()
         WHERE id = ANY($1::text[]) AND status = 'available'
         RETURNING *`,
        [requestedIds]
      );
      if (update.rowCount !== requestedIds.length) {
        throw new Error('No se pudieron reservar todas las tablas en la transacción.');
      }

      const updatedById = new Map(update.rows.map((row) => [row.id, mapBoard(row)]));
      return {
        reserved: requestedIds.map((id) => updatedById.get(id)).filter(Boolean),
        conflicts: [],
      };
    },

    async setStatus(requestedIds, status) {
      if (requestedIds.length === 0) return [];
      const result = await db.query(
        `UPDATE bingo_boards
         SET status = $2, updated_at = NOW()
         WHERE id = ANY($1::text[])
         RETURNING *`,
        [requestedIds, status]
      );
      const byId = new Map(result.rows.map((row) => [row.id, mapBoard(row)]));
      return requestedIds.map((id) => byId.get(id)).filter(Boolean);
    },

    async resetAll() {
      const result = await db.query(
        `UPDATE bingo_boards
         SET status = 'available', updated_at = NOW()
         WHERE status <> 'available'`
      );
      return result.rowCount;
    },
  };

  return { settings, boards };
}

async function createPostgresRepositories(config, logger = console) {
  const pool = createPool(config);
  pool.on('error', (error) => {
    logger.error('[postgres] error en conexión inactiva:', error.message);
  });

  // Falla rápido si la base de datos no responde o la URL es incorrecta.
  await pool.query('SELECT 1');
  await ensureSchema(pool);

  const withTransaction = async (task) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tx = buildHandle(client);
      const result = await task(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        logger.error('[postgres] error en ROLLBACK:', rollbackError.message);
      }
      throw error;
    } finally {
      client.release();
    }
  };

  const poolHandle = buildHandle(pool);

  return {
    driver: 'postgres',
    settings: {
      get: poolHandle.settings.get,
      ensureDefaults: (defaults) => withTransaction((tx) => tx.settings.ensureDefaults(defaults)),
      updatePrice: (price) => withTransaction((tx) => tx.settings.updatePrice(price)),
      incrementRound: () => withTransaction((tx) => tx.settings.incrementRound()),
    },
    boards: {
      list: poolHandle.boards.list,
      count: poolHandle.boards.count,
      getByIds: poolHandle.boards.getByIds,
      createMany: (newBoards) => withTransaction((tx) => tx.boards.createMany(newBoards)),
      reserve: (ids) => withTransaction((tx) => tx.boards.reserve(ids)),
      setStatus: (ids, status) => withTransaction((tx) => tx.boards.setStatus(ids, status)),
      resetAll: () => withTransaction((tx) => tx.boards.resetAll()),
    },
    withTransaction,
    close: () => pool.end(),
  };
}

module.exports = { createPostgresRepositories };
