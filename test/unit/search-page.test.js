'use strict';

// The search page parts on a made-up page: ordering, the badge row, the pop-up, cards added
// by the scan, and what happens while the extension is switched off.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

const cards = [
  m.searchCard({ asin: 'B0TEST0001', index: 1, price: 50, ref: { label: 'Typical:', amount: 60 } }),
  m.searchCard({ asin: 'B0TEST0002', index: 2, price: 50, ref: { label: 'Typical:', amount: 60 } }),
  m.searchCard({ asin: 'B0TEST0003', index: 3, price: 30, ref: { label: 'Typical:', amount: 60 } }),
];
setupDom(m.searchPage({ cards }), 'https://www.amazon.com/s?k=desk+lamp');
const DS = loadLib();
const US = DS.stores.STORES['www.amazon.com'];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const slot = () => globalThis.document.querySelector('.s-main-slot');
const asins = () =>
  [...slot().querySelectorAll(':scope > [data-asin]')].map((c) => c.getAttribute('data-asin'));
const strayText = () =>
  [...slot().childNodes].filter((n) => n.nodeType === 3 && n.nodeValue.trim()).length;

// A card whose reading throws, as an unexpected Amazon layout might.
const readSearchCard = DS.card.readSearchCard;
DS.card.readSearchCard = (card, store) => {
  if (card.getAttribute('data-asin') === 'B0TEST0001') throw new Error('unreadable card');
  return readSearchCard(card, store);
};

DS.search.start(US);

test('a card that cannot be read stays in place and never breaks the order', async () => {
  await DS.settings.save({ order: 'pct' });
  DS.search.apply();
  DS.search.apply();
  assert.deepEqual(asins(), ['B0TEST0001', 'B0TEST0003', 'B0TEST0002']);
  assert.equal(strayText(), 0);
  assert.equal(slot().textContent.includes('undefined'), false);
  await DS.settings.save({ order: 'price' });
  DS.search.apply();
  assert.deepEqual(asins(), ['B0TEST0001', 'B0TEST0003', 'B0TEST0002']);
  assert.equal(strayText(), 0);
  await DS.settings.save({ order: 'amazon' });
  DS.search.apply();
  assert.deepEqual(asins(), ['B0TEST0001', 'B0TEST0002', 'B0TEST0003']);
});

test('the badge row stays inside the card when the price is a direct child', () => {
  const outer = fragment(
    `<div class="a-row"><div data-component-type="s-search-result" data-asin="B0TEST0099">` +
      `<h2>Made-up</h2>${m.mainPrice(20)}</div></div>`,
  );
  const card = outer.firstElementChild;
  const row = DS.badge.rowFromItems([{ type: 'none', text: 'No reference price' }], () => {});
  DS.badge.placeRow(card, row);
  assert.equal(row.parentElement, card);
  assert.equal(row.nextElementSibling, card.querySelector('.a-price'));
});

test('the pop-up closes when its badge is removed or rebuilt', async () => {
  const card = slot().querySelector('[data-asin="B0TEST0002"]');
  const badge = card.querySelector('.ds-badge');
  DS.popover.open(badge, () => ({ title: 'Details', body: [] }));
  assert.equal(DS.popover.isOpen(), true);
  // The row is rebuilt, as a switch to compact badges does.
  DS.badge.placeRow(
    card,
    DS.badge.rowFromItems([{ type: 'none', text: 'x' }], () => {}),
  );
  await wait(0);
  assert.equal(DS.popover.isOpen(), false);
  assert.equal(globalThis.document.querySelector('.ds-pop'), null);
  assert.equal(badge.getAttribute('aria-expanded'), 'false');
});

test('cards added by the scan lose inline handlers and javascript: addresses', () => {
  const card = fragment(
    `<div data-component-type="s-search-result" data-asin="B0TEST0201" onclick="alert(1)">` +
      `<a href="javascript:alert(2)" onmouseover="alert(3)">a</a>` +
      `<a href=" java&#9;script:alert(4)">b</a>` +
      `<a href="/dp/B0TEST0201">c</a>` +
      `<img src="x.png" onerror="alert(5)"><form action="javascript:alert(6)"></form>` +
      `<script>alert(7)</script><noscript>n</noscript></div>`,
  );
  DS.scan.prepareCard(card, 2);
  const all = [card, ...card.querySelectorAll('*')];
  for (const n of all) {
    for (const attr of n.attributes) {
      assert.equal(/^on/i.test(attr.name), false, `${n.tagName} keeps ${attr.name}`);
      assert.equal(/javascript/i.test(attr.value), false, `${n.tagName} keeps ${attr.value}`);
    }
  }
  assert.equal(card.querySelector('script, noscript'), null);
  assert.equal(card.querySelectorAll('a')[2].getAttribute('href'), '/dp/B0TEST0201');
  assert.equal(card.querySelector('img').getAttribute('src'), 'x.png');
  assert.equal(card.dataset.dsPage, '2');
});

test('while switched off, page changes are not watched; switching on watches again', async () => {
  await DS.settings.save({ enabled: false });
  DS.search.apply();
  assert.equal(globalThis.document.querySelector('.ds-strip'), null);
  const get = DS.settings.get;
  let reads = 0;
  DS.settings.get = () => {
    reads += 1;
    return get();
  };
  try {
    for (let i = 0; i < 3; i++) {
      slot().append(fragment(m.searchCard({ asin: `B0TESTOFF${i}`, price: 20 })));
      await wait(20);
    }
    await wait(250);
    assert.equal(reads, 0);
  } finally {
    DS.settings.get = get;
  }
  await DS.settings.save({ enabled: true });
  DS.search.apply();
  assert.ok(globalThis.document.querySelector('.ds-strip'));
  slot().append(
    fragment(
      m.searchCard({ asin: 'B0TESTON01', price: 20, ref: { label: 'Typical:', amount: 40 } }),
    ),
  );
  await wait(250);
  assert.ok(slot().querySelector('[data-asin="B0TESTON01"] .ds-badges'));
});
