'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');

setupDom();
const DS = loadLib();
const M = DS.money;

test('parseAmount reads the formats of all four stores', () => {
  assert.equal(M.parseAmount('$1,299.99'), 1299.99);
  assert.equal(M.parseAmount('$29.99'), 29.99);
  assert.equal(M.parseAmount('£12.50'), 12.5);
  assert.equal(M.parseAmount('CDN$ 5.00'), 5);
  assert.equal(M.parseAmount('A$19.95'), 19.95);
  assert.equal(M.parseAmount('$1,299'), 1299);
  assert.equal(M.parseAmount('$0.99'), 0.99);
  assert.equal(M.parseAmount('$12,345,678.90'), 12345678.9);
});

test('parseAmount copes with other number formats and bad input', () => {
  assert.equal(M.parseAmount('1.299,99 €'), 1299.99);
  assert.equal(M.parseAmount('12,5'), 12.5);
  assert.equal(M.parseAmount('Free'), null);
  assert.equal(M.parseAmount(''), null);
  assert.equal(M.parseAmount(null), null);
});

test('parseAmount reads thousands split by a space, as in "1 299,99 $"', () => {
  assert.equal(M.parseAmount('1\u00a0299,99 $'), 1299.99);
  assert.equal(M.parseAmount('1\u202f299,99 $'), 1299.99);
  assert.equal(M.parseAmount('12 345,00 $'), 12345);
  // A space alone does not join numbers that are not groups of three.
  assert.equal(M.parseAmount('5 10'), 5);
  assert.equal(M.parseAmount('19.99 299 sold'), 19.99);
  // Without cents, the groups are one number only when a currency sign follows.
  assert.equal(M.parseAmount('1 299 $'), 1299);
  assert.equal(M.parseAmount('1\u00a0299\u00a0$'), 1299);
  assert.equal(M.parseAmount('12 345 678 €'), 12345678);
  assert.equal(M.parseAmount('$5\u00a0100 count'), 5);
  assert.equal(M.parseAmount('$5 100 count'), 5);
  // With the sign in front, the next group is another number.
  assert.equal(M.parseAmount('$5 100.00'), 5);
  assert.equal(M.parseAmount('$24 500 $'), 24);
});

test('formatMoney writes each store currency', () => {
  const { STORES } = DS.stores;
  const { formatMoney } = M;
  assert.equal(formatMoney(1299.99, STORES['www.amazon.com']), '$1,299.99');
  assert.equal(formatMoney(8.5, STORES['www.amazon.co.uk']), '£8.50');
  assert.equal(formatMoney(5, STORES['www.amazon.ca']), '$5.00');
  assert.equal(formatMoney(19.95, STORES['www.amazon.com.au']), '$19.95');
});
