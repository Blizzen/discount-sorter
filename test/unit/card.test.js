'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const { searchCard, coupons } = require('../support/markup.js');

setupDom();
const DS = loadLib();
const { STORES } = DS.stores;
const US = STORES['www.amazon.com'];
const UK = STORES['www.amazon.co.uk'];
const AU = STORES['www.amazon.com.au'];
const CA = STORES['www.amazon.ca'];

function read(opts, store = US) {
  return DS.card.readSearchCard(fragment(searchCard({ asin: 'B000TEST01', ...opts })), store);
}

test('reads a Typical reference price', () => {
  const d = read({ price: 29.99, ref: { label: 'Typical:', amount: 44.99 } });
  assert.equal(d.price, 29.99);
  assert.equal(d.ref.kind, 'typical');
  assert.equal(d.ref.amount, 44.99);
  assert.equal(d.pct, 33);
  assert.equal(d.url, '/dp/B000TEST01');
});

test('reads List and Was reference prices', () => {
  assert.equal(read({ price: 50, ref: { label: 'List:', amount: 100 } }).ref.kind, 'list');
  assert.equal(read({ price: 50, ref: { label: 'List Price:', amount: 100 } }).ref.kind, 'list');
  assert.equal(read({ price: 50, ref: { label: 'Was:', amount: 80 } }).ref.kind, 'was');
});

test('an unlabeled struck price counts as List', () => {
  const d = read({ price: 50, ref: { amount: 100 } });
  assert.equal(d.ref.kind, 'list');
  assert.equal(d.checkHistory, false);
  assert.equal(d.pct, 50);
});

test('reads the lowest price in 30 days as a reference and as a chip', () => {
  const d = read({ price: 20, ref: { label: 'Lowest price in 30 days:', amount: 25 } });
  assert.equal(d.ref.kind, 'low30');
  assert.equal(d.low30, true);
  const chip = read({ price: 20, low30: true });
  assert.equal(chip.ref, null);
  assert.equal(chip.low30, true);
});

test('ignores One-Time Price, New Price and unit prices', () => {
  assert.equal(read({ price: 18, ref: { label: 'One-Time Price:', amount: 20 } }).ref, null);
  assert.equal(read({ price: 180, ref: { label: 'New Price:', amount: 250 } }).ref, null);
  const unit = read({ price: 12.99, unit: 0.54 });
  assert.equal(unit.ref, null);
  assert.equal(unit.pct, 0);
});

test('See price in cart items have no price', () => {
  const d = read({ inCart: true });
  assert.equal(d.inCart, true);
  assert.equal(d.price, null);
  assert.equal(d.readable, false);
});

test('reads coupons in the current and older wording', () => {
  const youPay = read({ price: 10.99, coupon: coupons.youPay('$8.99') });
  assert.equal(youPay.coupon.kind, 'final');
  assert.equal(youPay.couponPrice, 8.99);
  const applied = read({ price: 20, coupon: coupons.applied('10%') });
  assert.equal(applied.couponPrice, 18);
  const old = read({ price: 20, coupon: coupons.saveOld('$5.00') });
  assert.equal(old.couponPrice, 15);
});

test('reads a UK voucher with an RRP', () => {
  const d = read(
    {
      store: 'uk',
      price: 15,
      ref: { label: 'RRP:', amount: 25 },
      coupon: coupons.voucher('10%'),
    },
    UK,
  );
  assert.equal(d.ref.kind, 'rrp');
  assert.equal(d.pct, 40);
  assert.equal(d.couponPrice, 13.5);
});

test('an unlabeled struck price counts as RRP in the UK and Australia', () => {
  assert.equal(read({ store: 'uk', price: 10, ref: { amount: 20 } }, UK).ref.kind, 'rrp');
  assert.equal(read({ store: 'au', price: 10, ref: { amount: 20 } }, AU).ref.kind, 'rrp');
  assert.equal(read({ store: 'ca', price: 10, ref: { amount: 20 } }, CA).ref.kind, 'list');
});

test('ignores the hidden duplicate copies of coupon text', () => {
  const d = read({ price: 20, coupon: coupons.withHiddenCopy('10%', '50%') });
  assert.equal(d.coupon.value, 10);
  assert.equal(d.couponPrice, 18);
});

test('reads deal types and Prime-only prices', () => {
  assert.equal(read({ price: 10, deal: 'Limited time deal' }).deal, 'Limited time deal');
  assert.equal(read({ price: 10, deal: 'Lightning Deal' }).deal, 'Lightning deal');
  const prime = read({
    price: 10,
    prime: '<div class="a-row"><span class="a-color-secondary">Prime Member Price</span></div>',
  });
  assert.equal(prime.primeOnly, true);
  assert.equal(read({ price: 10 }).primeOnly, false);
});

test('detects sponsored cards', () => {
  assert.equal(read({ price: 10, sponsored: true }).sponsored, true);
  assert.equal(read({ price: 10 }).sponsored, false);
});

test('reads large prices with thousands separators', () => {
  const d = read({ price: 1299.99, ref: { label: 'List:', amount: 1599.99 } });
  assert.equal(d.price, 1299.99);
  assert.equal(d.ref.amount, 1599.99);
  assert.equal(d.pct, 19);
});

test('a card without any price is not readable and does not throw', () => {
  const card = fragment('<div data-component-type="s-search-result" data-asin="B000TEST02"></div>');
  const d = DS.card.readSearchCard(card, US);
  assert.equal(d.readable, false);
});

test('Prime-only follows price wording, not the delivery offer', () => {
  const { flagsFromText } = DS.card;
  assert.equal(flagsFromText('Exclusive Prime price').primeOnly, true);
  assert.equal(flagsFromText('Prime Member Price').primeOnly, true);
  assert.equal(flagsFromText('Prime exclusive deal').primeOnly, true);
  assert.equal(flagsFromText('Join Prime to buy this item at $19.99').primeOnly, true);
  assert.equal(flagsFromText('Join Prime to get FREE delivery Tomorrow, Dec 4').primeOnly, false);
  assert.equal(flagsFromText('Get Fast, Free Shipping with Amazon Prime').primeOnly, false);
  assert.equal(flagsFromText('FREE delivery for Prime members').primeOnly, false);
});

test('Click to see price items have no price', () => {
  const card = fragment(
    '<div data-component-type="s-search-result" data-asin="B000TEST03"><h2>x</h2>' +
      '<div data-cy="price-recipe"><a href="/dp/B000TEST03">Click to see price</a></div></div>',
  );
  const d = DS.card.readSearchCard(card, US);
  assert.equal(d.inCart, true);
  assert.equal(d.price, null);
  assert.equal(d.readable, false);
});

test('a split price with a blank screen reader copy is read from its parts', () => {
  const price = (whole, fraction) =>
    fragment(
      '<span class="a-price priceToPay"><span class="a-offscreen"> </span>' +
        `<span aria-hidden="true"><span class="a-price-symbol">$</span><span class="a-price-whole">${whole}<span class="a-price-decimal">.</span></span>` +
        `<span class="a-price-fraction">${fraction}</span></span></span>`,
    );
  assert.equal(DS.money.readPrice(price('9', '99'), US).amount, 9.99);
  assert.equal(DS.money.readPrice(price('1,299', '00'), US).amount, 1299);
  assert.equal(DS.money.readPrice(price('59', '99'), US).amount, 59.99);
});
