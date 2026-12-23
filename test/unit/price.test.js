'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');

setupDom();
const DS = loadLib();
const P = DS.price;
const US = DS.stores.STORES['www.amazon.com'];
const UK = DS.stores.STORES['www.amazon.co.uk'];

test('classifyLabel knows each reference price', () => {
  assert.equal(P.classifyLabel('Typical:'), 'typical');
  assert.equal(P.classifyLabel('Typical price:'), 'typical');
  assert.equal(P.classifyLabel('List:'), 'list');
  assert.equal(P.classifyLabel('List Price:'), 'list');
  assert.equal(P.classifyLabel('Was:'), 'was');
  assert.equal(P.classifyLabel('RRP:'), 'rrp');
  assert.equal(P.classifyLabel('Lowest price in 30 days:'), 'low30');
  assert.equal(P.classifyLabel('Price:'), 'unknown');
  assert.equal(P.classifyLabel(''), null);
});

test('classifyLabel ignores prices that are not discounts', () => {
  assert.equal(P.classifyLabel('One-Time Price:'), 'ignore');
  assert.equal(P.classifyLabel('One-time purchase:'), 'ignore');
  assert.equal(P.classifyLabel('New Price:'), 'ignore');
  assert.equal(P.classifyLabel('Subscribe & Save:'), 'ignore');
  assert.equal(P.classifyLabel('($0.54/Count)'), 'ignore');
  assert.equal(P.classifyLabel('per ounce'), 'ignore');
});

test('parseCoupon reads the current coupon wording', () => {
  assert.deepEqual(P.parseCoupon('You pay $8.99 with coupon', US), {
    kind: 'final',
    value: 8.99,
    text: 'You pay $8.99 with coupon',
  });
  assert.equal(P.parseCoupon('10% off coupon applied', US).kind, 'pct');
  assert.equal(P.parseCoupon('10% off coupon applied', US).value, 10);
  assert.equal(P.parseCoupon('$5.00 off coupon applied', US).kind, 'amount');
  assert.equal(P.parseCoupon('$5.00 off coupon applied', US).value, 5);
});

test('parseCoupon reads the older wording', () => {
  assert.deepEqual(
    [
      P.parseCoupon('Save 15% with coupon', US).kind,
      P.parseCoupon('Save 15% with coupon', US).value,
    ],
    ['pct', 15],
  );
  assert.equal(P.parseCoupon('Save $5.00 with coupon', US).value, 5);
  assert.equal(P.parseCoupon('Save 15%with coupon', US).value, 15);
  assert.equal(P.parseCoupon('Save an extra 5% with coupon', US).value, 5);
});

test('parseCoupon reads UK vouchers', () => {
  assert.equal(P.parseCoupon('Save 10% with voucher', US).value, 10);
  assert.equal(P.parseCoupon('Save £5.00 with voucher', UK).value, 5);
  assert.equal(P.parseCoupon('You pay £8.99 with voucher', UK).value, 8.99);
  assert.equal(P.parseCoupon('Apply 20% voucher', US).value, 20);
  assert.equal(P.parseCoupon('10% voucher applied', US).value, 10);
});

test('parseCoupon reads the product page wording', () => {
  const pct = P.parseCoupon('Coupon: Apply 10% coupon Shop items | Terms', US);
  assert.deepEqual([pct.kind, pct.value], ['pct', 10]);
  const amount = P.parseCoupon('Coupon: Apply $2.00 coupon Shop items | Terms', US);
  assert.deepEqual([amount.kind, amount.value], ['amount', 2]);
  assert.equal(P.parseCoupon('Save 10% at checkout', US), null);
  assert.equal(P.parseCoupon('Save 5% on 3 select item(s)', US), null);
  assert.equal(P.parseCoupon('Save 20% with Trade-In', US), null);
});

test('parseCoupon ignores text without a coupon', () => {
  assert.equal(P.parseCoupon('FREE delivery Tue, Dec 9', US), null);
  assert.equal(P.parseCoupon('Coupons available', US), null);
  assert.equal(P.parseCoupon('', US), null);
});

test('priceAfterCoupon applies each coupon kind', () => {
  assert.equal(P.priceAfterCoupon(20, { kind: 'pct', value: 10 }), 18);
  assert.equal(P.priceAfterCoupon(20, { kind: 'amount', value: 5 }), 15);
  assert.equal(P.priceAfterCoupon(20, { kind: 'final', value: 17.5 }), 17.5);
  assert.equal(P.priceAfterCoupon(20, { kind: 'amount', value: 25 }), null);
  assert.equal(P.priceAfterCoupon(20, { kind: 'final', value: 21 }), null);
  assert.equal(P.priceAfterCoupon(null, { kind: 'pct', value: 10 }), null);
});

test('a 20% coupon shows as 20%, never 19 (float rounding)', () => {
  // 1 - 8 / 10 is 0.19999999999999996 in floating point.
  assert.equal(P.shownPercent(P.exactPercentOff(10, 8)), 20);
  const a = P.analyze({ price: 10, refs: [], coupon: { kind: 'pct', value: 20 } });
  assert.equal(a.couponPrice, 8);
  assert.equal(a.total, 20);
  assert.equal(a.couponPct, 20);
  const b = P.analyze({ price: 24.99, refs: [], coupon: { kind: 'pct', value: 20 } });
  assert.equal(b.couponPrice, 19.99);
  assert.equal(b.total, 20);
});

test('exactPercentOff and shownPercent', () => {
  assert.equal(P.round1(P.exactPercentOff(44.99, 29.99)), 33.3);
  assert.equal(P.shownPercent(33.3), 33);
  assert.equal(P.shownPercent(19.95), 20);
  assert.equal(P.exactPercentOff(10, 10), 0);
  assert.equal(P.exactPercentOff(10, 12), 0);
  assert.equal(P.exactPercentOff(0, 5), 0);
});

test('the badge number is rounded once: 24.46% off shows as 24, not 25', () => {
  assert.equal(P.shownPercent(P.exactPercentOff(100, 75.54)), 24);
  const a = P.analyze({ price: 75.54, refs: [{ kind: 'typical', amount: 100 }] });
  assert.equal(a.pct, 24);
  assert.equal(a.total, 24);
  const b = P.analyze({ price: 75.5, refs: [{ kind: 'typical', amount: 100 }] });
  assert.equal(b.pct, 25);
});

test('analyze picks the reference in priority order and skips prices that are not higher', () => {
  const a = P.analyze({
    price: 30,
    refs: [
      { kind: 'list', amount: 60 },
      { kind: 'typical', amount: 40 },
    ],
  });
  assert.equal(a.ref.kind, 'typical');
  assert.equal(a.pct, 25);
  const b = P.analyze({
    price: 30,
    refs: [
      { kind: 'typical', amount: 28 },
      { kind: 'list', amount: 50 },
    ],
  });
  assert.equal(b.ref.kind, 'list');
  const c = P.analyze({ price: 30, refs: [{ kind: 'ignore', amount: 50 }] });
  assert.equal(c.ref, null);
  assert.equal(c.pct, 0);
});

test('analyze adds coupon math on top of the reference', () => {
  const a = P.analyze({
    price: 30,
    refs: [{ kind: 'typical', amount: 40 }],
    coupon: { kind: 'pct', value: 10 },
  });
  assert.equal(a.pct, 25);
  assert.equal(a.couponPrice, 27);
  assert.equal(a.total, 33);
  assert.equal(a.saved, 13);
  assert.equal(a.finalPrice, 27);
});

test('check price history only for 60% or more off a List or RRP price', () => {
  const list = P.analyze({ price: 40, refs: [{ kind: 'list', amount: 100 }] });
  assert.equal(list.checkHistory, true);
  const rrp = P.analyze({ price: 40, refs: [{ kind: 'rrp', amount: 100 }] });
  assert.equal(rrp.checkHistory, true);
  const typical = P.analyze({ price: 40, refs: [{ kind: 'typical', amount: 100 }] });
  assert.equal(typical.checkHistory, false);
  const low = P.analyze({ price: 41, refs: [{ kind: 'list', amount: 100 }] });
  assert.equal(low.pct, 59);
  assert.equal(low.checkHistory, false);
});

test('level darkens as the discount grows', () => {
  assert.deepEqual(
    [0, 5, 10, 25, 40, 60, 90].map((p) => P.level(p)),
    [0, 1, 2, 3, 4, 5, 5],
  );
});

test('the price after a coupon rounds half a cent up, whatever the float noise', () => {
  // 10.5 * 0.95 is 9.975, but 9.975 * 100 is 997.4999999999999 in floating point.
  assert.equal(P.priceAfterCoupon(10.5, { kind: 'pct', value: 5 }), 9.98);
  assert.equal(P.priceAfterCoupon(5.5, { kind: 'pct', value: 5 }), 5.23);
  for (let cents = 1; cents <= 20000; cents++) {
    for (const pct of [5, 10, 15, 20, 25, 30, 50]) {
      const exact = cents * (100 - pct); // in hundredths of a cent
      const expected = Math.floor((exact + 50) / 100) / 100;
      const after = P.priceAfterCoupon(cents / 100, { kind: 'pct', value: pct });
      if (expected > 0 && expected < cents / 100) {
        assert.equal(after, expected, `${cents / 100} less ${pct}%`);
      }
    }
  }
});

test('the price after a coupon with a decimal in its % is right to the cent', () => {
  assert.equal(P.priceAfterCoupon(3.75, { kind: 'pct', value: 16.4 }), 3.14);
  assert.equal(P.priceAfterCoupon(5, { kind: 'pct', value: 34.9 }), 3.26);
  for (let cents = 5; cents <= 100000; cents += 45) {
    for (let tenths = 1; tenths < 1000; tenths += 14) {
      const exact = BigInt(cents) * BigInt(1000 - tenths); // in thousandths of a cent
      const expected = Number((exact + 500n) / 1000n) / 100;
      const after = P.priceAfterCoupon(cents / 100, { kind: 'pct', value: tenths / 10 });
      if (expected > 0 && expected < cents / 100 && after !== expected) {
        assert.fail(`${cents / 100} less ${tenths / 10}% gave ${after}, not ${expected}`);
      }
    }
  }
});
