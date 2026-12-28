'use strict';

const { AppError } = require('../errors/AppError');
const { MAX_PRICE, PRICE_DECIMALS } = require('../config/constants');

const FACTOR = 10 ** PRICE_DECIMALS;

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * FACTOR) / FACTOR;
}

/**
 * Convierte y valida el precio por tabla recibido (número o string numérico).
 * Devuelve el precio redondeado a 2 decimales o lanza AppError 400.
 */
function normalizePrice(rawValue) {
  let value = rawValue;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(',', '.');
    value = cleaned === '' ? NaN : Number(cleaned);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError(400, 'INVALID_PRICE', 'El precio por tabla debe ser un número válido.');
  }
  const rounded = roundMoney(value);
  if (rounded <= 0) {
    throw new AppError(400, 'INVALID_PRICE', 'El precio por tabla debe ser mayor que 0.');
  }
  if (rounded > MAX_PRICE) {
    throw new AppError(400, 'INVALID_PRICE', `El precio por tabla no puede superar ${MAX_PRICE}.`);
  }
  return rounded;
}

/**
 * Calcula el total en centavos para evitar errores de punto flotante.
 */
function calculateTotal(unitPrice, quantity) {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new Error('Cantidad inválida para calcular el total.');
  }
  const cents = Math.round(unitPrice * 100) * quantity;
  return cents / 100;
}

module.exports = { normalizePrice, calculateTotal, roundMoney };
