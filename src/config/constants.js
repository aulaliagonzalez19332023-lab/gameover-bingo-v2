'use strict';

const BOARD_COUNT = 60;

const STATUSES = Object.freeze(['available', 'reserved', 'sold']);

const DEFAULT_PRICE = 5;
const DEFAULT_CURRENCY = 'USD';
const MAX_PRICE = 100000;
const PRICE_DECIMALS = 2;

const MAX_SELECTION = 200;

module.exports = {
  BOARD_COUNT,
  STATUSES,
  DEFAULT_PRICE,
  DEFAULT_CURRENCY,
  MAX_PRICE,
  PRICE_DECIMALS,
  MAX_SELECTION,
};
