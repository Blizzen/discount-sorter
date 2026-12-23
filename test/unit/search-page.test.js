'use strict';

// The search page parts on a made-up page: ordering, the badge row, the pop-up, cards added
// by the scan, and what happens while the extension is switched off.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment, takeErrors } = require('../support/dom.js');
const m = require('../support/markup.js');

const cards = [
  m.searchCard({ asin: 'B0TEST0001', index: 1, price: 50, ref: { label: 'Typical:', amount: 60 } }),
  m.searchCard({ asin: 'B0TEST0002', index: 2, price: 50, ref: { label: 'Typical:', amount: 60 } }),
  m.searchCard({ asin: 'B0TEST0003', index: 3, price: 30, ref: { label: 'Typical:', amount: 60 } }),
];
setupDom(m.searchPage({ cards }), 'https://www.amazon.com/s?k=desk+lamp');
const DS = loadLib();
const US = DS.stores.STORES['www.amazon.com'];
const wait = stopClock();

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
  // Reported once, however often the card is read.
  assert.deepEqual(takeErrors(), ['unreadable card']);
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

test("in Amazon's order, a result that Amazon redraws or inserts stays where Amazon put it", async () => {
  const before = asins();
  const card = slot().querySelector('[data-asin="B0TEST0002"]');
  card.replaceWith(
    fragment(
      m.searchCard({ asin: 'B0TEST0002', price: 45, ref: { label: 'Typical:', amount: 60 } }),
    ),
  );
  slot()
    .querySelector('[data-asin="B0TEST0003"]')
    .before(fragment(m.searchCard({ asin: 'B0TESTNEW1', price: 5 })));
  await wait(250);
  assert.ok(slot().querySelector('[data-asin="B0TEST0002"] .ds-badges'));
  const expected = [...before];
  expected.splice(expected.indexOf('B0TEST0003'), 0, 'B0TESTNEW1');
  assert.deepEqual(asins(), expected);
  // Sorting and going back keeps that order too.
  await DS.settings.save({ order: 'price' });
  DS.search.apply();
  assert.notDeepEqual(asins(), expected);
  await DS.settings.save({ order: 'amazon' });
  DS.search.apply();
  assert.deepEqual(asins(), expected);
});

test("while sorted, a redrawn result keeps its place in Amazon's order", async () => {
  const before = asins();
  await DS.settings.save({ order: 'price' });
  DS.search.apply();
  slot()
    .querySelector('[data-asin="B0TEST0002"]')
    .replaceWith(
      fragment(
        m.searchCard({ asin: 'B0TEST0002', price: 44, ref: { label: 'Typical:', amount: 60 } }),
      ),
    );
  await wait(250);
  await DS.settings.save({ order: 'amazon' });
  DS.search.apply();
  assert.deepEqual(asins(), before);
});

test('a price that Amazon changes inside a card is read again', async () => {
  const card = slot().querySelector('[data-asin="B0TEST0003"]');
  assert.equal(card.querySelector('.ds-badge').textContent, `${DS.MINUS}50% vs Typical`);
  // Another color was picked: Amazon redraws the inside of the card.
  const fresh = fragment(
    m.searchCard({ asin: 'B0TEST0003', price: 45, ref: { label: 'Typical:', amount: 60 } }),
  );
  card
    .querySelector('[data-cy="price-recipe"]')
    .replaceWith(fresh.querySelector('[data-cy="price-recipe"]'));
  await wait(250);
  assert.equal(card.querySelectorAll('.ds-badges').length, 1);
  assert.equal(card.querySelector('.ds-badge').textContent, `${DS.MINUS}25% vs Typical`);
  // The whole inside is replaced, badge included.
  card.replaceChildren(
    ...fragment(
      m.searchCard({ asin: 'B0TEST0003', price: 30, ref: { label: 'Typical:', amount: 60 } }),
    ).childNodes,
  );
  await wait(250);
  assert.equal(card.querySelector('.ds-badge').textContent, `${DS.MINUS}50% vs Typical`);
});

test('a change inside a card that keeps its price leaves the badge alone', async () => {
  const card = slot().querySelector('[data-asin="B0TEST0003"]');
  const badge = card.querySelector('.ds-badge');
  badge.focus();
  card.firstElementChild.append(fragment('<div>In stock</div>'));
  await wait(250);
  assert.equal(card.querySelector('.ds-badge'), badge);
  assert.equal(globalThis.document.activeElement, badge);
});

test('a number box shows the number in use, not one outside its range', async () => {
  const input = DS.search.controls().minPct;
  input.focus();
  input.value = '200';
  input.dispatchEvent(new globalThis.Event('change'));
  await wait(400);
  assert.equal(DS.settings.get().minPct, 95);
  assert.equal(input.value, '95');
  input.value = '0';
  input.dispatchEvent(new globalThis.Event('change'));
  await wait(400);
  assert.equal(input.value, '');
  input.blur();
});

test('a held arrow key in a number box is saved once, or at once on leaving the box', async () => {
  const input = DS.search.controls().minPct;
  const { save } = DS.settings;
  const saves = [];
  DS.settings.save = (partial) => {
    saves.push(partial.minPct);
    return save(partial);
  };
  const hold = async (from, to) => {
    for (let n = from; n <= to; n += 1) {
      input.value = String(n);
      input.dispatchEvent(new globalThis.Event('input'));
      input.dispatchEvent(new globalThis.Event('change'));
      await wait(30);
    }
  };
  try {
    input.focus();
    await hold(1, 20);
    assert.deepEqual(saves, []);
    await wait(400);
    assert.deepEqual(saves, [20]);
    await hold(21, 25);
    input.blur();
    assert.deepEqual(saves, [20, 25]);
    await wait(500);
    assert.deepEqual(saves, [20, 25]);
  } finally {
    DS.settings.save = save;
    await DS.settings.save({ minPct: 0 });
    DS.search.apply();
  }
});

test('a number is saved when the page is left before it settled', async () => {
  const input = DS.search.controls().minPct;
  input.focus();
  input.value = '40';
  input.dispatchEvent(new globalThis.Event('input'));
  input.dispatchEvent(new globalThis.Event('change'));
  globalThis.window.dispatchEvent(new globalThis.window.Event('pagehide'));
  assert.equal(DS.settings.get().minPct, 40);
  await DS.settings.save({ minPct: 0 });
  DS.search.apply();
  input.blur();
});

test('Enter saves the number at once, and once', async () => {
  const input = DS.search.controls().minPct;
  const { save } = DS.settings;
  const saves = [];
  DS.settings.save = async (partial) => {
    saves.push(partial.minPct);
    await save(partial);
    return true;
  };
  try {
    input.focus();
    input.value = '200';
    input.dispatchEvent(new globalThis.Event('input'));
    input.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'Enter' }));
    assert.deepEqual(saves, [200]);
    assert.equal(input.value, '95');
    input.dispatchEvent(new globalThis.Event('change'));
    await wait(500);
    assert.deepEqual(saves, [200]);
  } finally {
    DS.settings.save = save;
    await DS.settings.save({ minPct: 0 });
    DS.search.apply();
    input.blur();
  }
});

test('a number that was refused is sent again when it is entered again', async () => {
  const input = DS.search.controls().minPct;
  const { save } = DS.settings;
  const answers = [false, true];
  const saves = [];
  DS.settings.save = async (partial) => {
    saves.push(partial.minPct);
    await save(partial);
    return answers.shift();
  };
  const enter = async () => {
    input.value = '30';
    input.dispatchEvent(new globalThis.Event('change'));
    await wait(400);
  };
  try {
    await enter();
    await enter();
    await enter();
    assert.deepEqual(saves, [30, 30]);
  } finally {
    DS.settings.save = save;
    await DS.settings.save({ minPct: 0 });
    DS.search.apply();
  }
});

test('a number box in use shows a change from elsewhere, but keeps what is being typed', async () => {
  const input = DS.search.controls().minPct;
  input.focus();
  input.value = '200';
  input.dispatchEvent(new globalThis.Event('input'));
  await wait(400);
  assert.equal(DS.settings.get().minPct, 95);
  assert.equal(input.value, '200');
  await DS.settings.save({ minPct: 0 }); // As a reset in the pop-up would.
  DS.search.apply();
  assert.equal(globalThis.document.activeElement, input);
  assert.equal(input.value, '');
  input.value = '3';
  input.dispatchEvent(new globalThis.Event('input'));
  await DS.settings.save({ minPct: 50 });
  DS.search.apply();
  assert.equal(input.value, '3');
  await wait(400);
  assert.equal(DS.settings.get().minPct, 3);
  await DS.settings.save({ minPct: 0 });
  DS.search.apply();
  input.blur();
});

test('a price that changed while switched off is read again when switched on', async () => {
  await DS.settings.save({ enabled: false });
  DS.search.apply();
  const card = slot().querySelector('[data-asin="B0TEST0003"]');
  const fresh = m.searchCard({
    asin: 'B0TEST0003',
    price: 54,
    ref: { label: 'Typical:', amount: 60 },
  });
  card.replaceChildren(...fragment(fresh).childNodes);
  await DS.settings.save({ enabled: true });
  DS.search.apply();
  assert.equal(card.querySelector('.ds-badge').textContent, `${DS.MINUS}10% vs Typical`);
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
