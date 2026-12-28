'use strict';

const COLUMN_LETTERS = Object.freeze(['B', 'I', 'N', 'G', 'O']);
const COLUMN_RANGES = Object.freeze({
  B: [1, 15],
  I: [16, 30],
  N: [31, 45],
  G: [46, 60],
  O: [61, 75],
});
const FREE_CELL = null;
const FREE_ROW = 2;
const FREE_COL = 2;

function hashString(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(values, random) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function buildNumbers(random) {
  const columns = COLUMN_LETTERS.map((letter) => {
    const [min, max] = COLUMN_RANGES[letter];
    const pool = [];
    for (let n = min; n <= max; n += 1) pool.push(n);
    return shuffle(pool, random).slice(0, 5);
  });

  const numbers = [];
  for (let row = 0; row < 5; row += 1) {
    const rowValues = [];
    for (let col = 0; col < 5; col += 1) {
      rowValues.push(row === FREE_ROW && col === FREE_COL ? FREE_CELL : columns[col][row]);
    }
    numbers.push(rowValues);
  }
  return numbers;
}

/**
 * Valida que una tabla sea 5x5, respete los rangos de cada columna (B-I-N-G-O),
 * tenga el centro libre (null) y no repita números.
 * Lanza Error si la tabla no es válida.
 */
function validateBoard(board) {
  if (!board || typeof board !== 'object') {
    throw new Error('Tabla inválida: se esperaba un objeto con id y numbers.');
  }
  const { id, numbers } = board;
  if (typeof id !== 'string' || id.trim() === '') {
    throw new Error('Tabla inválida: falta el id.');
  }
  if (!Array.isArray(numbers) || numbers.length !== 5) {
    throw new Error(`Tabla ${id} inválida: debe tener 5 filas.`);
  }

  const seen = new Set();
  for (let row = 0; row < 5; row += 1) {
    if (!Array.isArray(numbers[row]) || numbers[row].length !== 5) {
      throw new Error(`Tabla ${id} inválida: cada fila debe tener 5 números.`);
    }
    for (let col = 0; col < 5; col += 1) {
      const cell = numbers[row][col];
      if (row === FREE_ROW && col === FREE_COL) {
        if (cell !== FREE_CELL) {
          throw new Error(`Tabla ${id} inválida: el centro debe ser libre.`);
        }
        continue;
      }
      const [min, max] = COLUMN_RANGES[COLUMN_LETTERS[col]];
      if (!Number.isInteger(cell) || cell < min || cell > max) {
        throw new Error(
          `Tabla ${id} inválida: el número ${cell} no corresponde a la columna ${COLUMN_LETTERS[col]}.`
        );
      }
      if (seen.has(cell)) {
        throw new Error(`Tabla ${id} inválida: el número ${cell} está repetido.`);
      }
      seen.add(cell);
    }
  }
  return true;
}

/**
 * Genera `count` tablas 5x5 únicas y deterministas (IDs "001", "002", ...).
 */
function generateBoards(count) {
  const boards = [];
  const seen = new Set();
  let collisions = 0;

  for (let index = 0; index < count; index += 1) {
    const position = index + 1;
    const id = String(position).padStart(3, '0');

    let board;
    let attempt = 0;
    do {
      const random = mulberry32(hashString(`${id}:${collisions}:${attempt}`));
      board = { id, position, numbers: buildNumbers(random) };
      validateBoard(board);
      attempt += 1;
    } while (seen.has(JSON.stringify(board.numbers)));

    seen.add(JSON.stringify(board.numbers));
    boards.push(board);
  }
  return boards;
}

module.exports = {
  COLUMN_LETTERS,
  COLUMN_RANGES,
  FREE_CELL,
  FREE_ROW,
  FREE_COL,
  buildNumbers,
  validateBoard,
  generateBoards,
};
