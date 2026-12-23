'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');

setupDom();
const DS = loadLib();
const S = DS.settings;
const US = DS.stores.STORES['www.amazon.com'];
const M = '−';

const item = (facts, index) => ({ data: DS.price.analyze({ refs: [], ...facts }), index });
const settings = (over) => S.sanitize({ ...S.DEFAULTS, ...over });

test('first-run settings: badges on, sponsored hidden, Amazon order, filters off', () => {
  const s = S.sanitize({});
  assert.equal(s.enabled, true);
  assert.equal(s.hideSponsored, true);
  assert.equal(s.order, 'amazon');
  assert.equal(s.dim, false);
  assert.equal(s.tipSeen, false);
  assert.equal(DS.order.filtersActive(s), false);
});

test('sanitize drops unknown keys and bad values', () => {
  const s = S.sanitize({ order: 'random', minPct: 400, minSaved: -3, compact: 'yes', extra: 1 });
  assert.equal(s.order, 'amazon');
  assert.equal(s.minPct, 95);
  assert.equal(s.minSaved, 0);
  assert.equal(S.sanitize({ minSaved: 5e6 }).minSaved, 5e6); // about 200 dollars in dong
  assert.equal(s.compact, false);
  assert.equal('extra' in s, false);
});

test('verdict applies each filter', () => {
  const sponsored = item({ price: 10, sponsored: true }, 0).data;
  assert.equal(DS.order.verdict(sponsored, settings()), 'sponsored');
  assert.equal(DS.order.verdict(sponsored, settings({ hideSponsored: false })), null);

  const deal = item(
    { price: 30, refs: [{ kind: 'typical', amount: 40 }], deal: 'Lightning deal' },
    0,
  ).data;
  assert.equal(DS.order.verdict(deal, settings({ minPct: 25 })), null);
  assert.equal(DS.order.verdict(deal, settings({ minPct: 30 })), 'filtered');
  assert.equal(DS.order.verdict(deal, settings({ minSaved: 10 })), null);
  assert.equal(DS.order.verdict(deal, settings({ minSaved: 11 })), 'filtered');
  assert.equal(DS.order.verdict(deal, settings({ dealsOnly: true })), null);
  assert.equal(DS.order.verdict(deal, settings({ couponsOnly: true })), 'filtered');

  const unreadable = item({ price: null, inCart: true }, 0).data;
  assert.equal(DS.order.verdict(unreadable, settings()), null);
  assert.equal(DS.order.verdict(unreadable, settings({ dealsOnly: true })), 'filtered');
});

test('the at-least filter counts the coupon and matches the rounded badge number', () => {
  const coupon = item({ price: 10, coupon: { kind: 'pct', value: 20 } }, 0).data;
  assert.equal(DS.order.verdict(coupon, settings({ minPct: 20 })), null);
});

test('sortItems orders by % off, $ saved and price after coupon, unreadable last', () => {
  const list = [
    item({ price: 50, refs: [{ kind: 'typical', amount: 100 }] }, 0),
    item({ price: null }, 1),
    item({ price: 10, refs: [{ kind: 'typical', amount: 30 }] }, 2),
    item({ price: 90, refs: [{ kind: 'list', amount: 150 }] }, 3),
  ];
  const ids = (order) => DS.order.sortItems(list, order).map((i) => i.index);
  assert.deepEqual(ids('pct'), [2, 0, 3, 1]);
  assert.deepEqual(ids('saved'), [3, 0, 2, 1]);
  assert.deepEqual(ids('price'), [2, 0, 3, 1]);
  assert.deepEqual(ids('amazon'), [0, 1, 2, 3]);
});

test('summarize counts results for the status line', () => {
  const list = [
    item({ price: 50, refs: [{ kind: 'typical', amount: 100 }] }, 0),
    item({ price: 10, refs: [{ kind: 'typical', amount: 100 }], sponsored: true }, 1),
    item({ price: 20 }, 2),
  ];
  assert.deepEqual(DS.order.summarize(list, settings({ minPct: 10 })), {
    total: 3,
    sponsored: 1,
    filtered: 1,
    best: 50,
    readable: 3,
  });
});

test('badgeItems: full and compact wording, three items at most', () => {
  const d = DS.price.analyze({
    price: 40,
    refs: [{ kind: 'list', amount: 100 }],
    coupon: { kind: 'amount', value: 5 },
    primeOnly: true,
    low30: true,
    deal: 'Limited time deal',
  });
  const full = DS.badge.badgeItems(d, settings(), US).map((i) => i.text);
  assert.deepEqual(full, [`${M}60% vs List`, `Coupon ${M}$5.00`, 'Prime-only price']);
  const compact = DS.badge.badgeItems(d, settings({ compact: true }), US).map((i) => i.text);
  assert.equal(compact[0], `${M}60%`);
});

test('trust signal order: Prime-only, check history, 30-day low, deal type', () => {
  const base = { price: 40, refs: [{ kind: 'list', amount: 100 }] };
  const sig = (extra) => DS.badge.trustSignal(DS.price.analyze({ ...base, ...extra }));
  assert.equal(sig({ primeOnly: true, low30: true }).type, 'prime');
  assert.equal(sig({ low30: true }).type, 'history');
  const typical = { price: 40, refs: [{ kind: 'typical', amount: 100 }] };
  assert.equal(
    DS.badge.trustSignal(DS.price.analyze({ ...typical, low30: true, deal: 'x' })).type,
    'low30',
  );
  assert.equal(
    DS.badge.trustSignal(DS.price.analyze({ ...typical, deal: 'Lightning deal' })).text,
    'Lightning deal',
  );
});

test('items without a price get no badge', () => {
  const d = DS.price.analyze({ price: null, inCart: true, refs: [] });
  assert.deepEqual(DS.badge.badgeItems(d, settings(), US), []);
});

test('the 1-year low line', () => {
  const d = DS.price.analyze({ price: 30, refs: [] });
  assert.equal(
    DS.badge.yearLowMessage(d, US, { status: 'found', amount: 25 }),
    '1-year low: $25.00. The price now is 20% above it.',
  );
  assert.equal(
    DS.badge.yearLowMessage(d, US, { status: 'found', amount: 30 }),
    '1-year low: $30.00. This is at or below the 1-year low.',
  );
  assert.equal(
    DS.badge.yearLowMessage(d, US, { status: 'none' }),
    'Amazon shows no 1-year low for this item.',
  );
});

test('the 1-year low line compares the price before the coupon', () => {
  const d = DS.price.analyze({ price: 30, refs: [], coupon: { kind: 'amount', value: 6 } });
  assert.equal(d.finalPrice, 24);
  assert.equal(
    DS.badge.yearLowMessage(d, US, { status: 'found', amount: 25 }),
    '1-year low: $25.00. The price now is 20% above it.',
  );
});
