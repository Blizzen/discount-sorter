'use strict';

// "Back to Amazon's order" after Amazon has drawn the results again while they were sorted.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment, takeErrors } = require('../support/dom.js');
const m = require('../support/markup.js');

const wait = stopClock();
const card = (id, price, extra) =>
  m.searchCard({ asin: 'B0TEST000' + id, price, ref: { label: 'Typical:', amount: 60 }, ...extra });
const slot = () => globalThis.document.querySelector('.s-main-slot');
const cards = () => [...slot().children].filter((c) => c.matches(DS.card.CARD_SEL));
/** The products in the order shown; a star marks a sponsored one. */
const shown = () =>
  cards()
    .map((c) => c.dataset.asin.slice(-1) + (c.classList.contains('AdHolder') ? '*' : ''))
    .join(' ');
let DS;

async function open(list, prepare = () => {}) {
  setupDom(m.searchPage({ query: 'x', cards: list }), 'https://www.amazon.com/s?k=x');
  DS = loadLib();
  await DS.settings.save({ hideSponsored: false });
  prepare();
  DS.search.start(DS.stores.STORES['www.amazon.com']);
}
async function sort(order) {
  await DS.settings.save({ order });
  DS.search.apply();
}
async function turn(enabled) {
  await DS.settings.save({ enabled });
  DS.search.apply();
}
/** Amazon fills the same list element with these results. */
function refill(list) {
  cards().forEach((c) => c.remove());
  for (const html of list) slot().lastElementChild.before(fragment(html));
}
const marks = () => globalThis.document.querySelectorAll('[data-ds-order]').length;

test('new results put into the same list while sorted: their own order comes back', async () => {
  await open([card('A', 50), card('B', 40), card('C', 30), card('D', 20)]);
  await sort('pct');
  refill([card('X', 10), card('C', 30), card('Y', 45), card('A', 50)]);
  await wait(250);
  await sort('amazon');
  assert.equal(shown(), 'X C Y A');
});

test('the same results put in another order by Amazon while sorted: that order comes back', async () => {
  await open([card('A', 50), card('B', 40), card('C', 30)]);
  await sort('pct');
  assert.equal(shown(), 'C B A');
  refill([card('B', 40), card('A', 50), card('C', 30)]);
  await wait(250);
  assert.equal(shown(), 'C B A');
  await sort('amazon');
  assert.equal(shown(), 'B A C');
});

test('every result redrawn where it is while sorted: the old order comes back', async () => {
  const price = { A: 50, B: 40, C: 30 };
  // Reading B fails, as an unexpected Amazon layout might make it.
  const breakB = () => {
    const read = DS.card.readSearchCard;
    DS.card.readSearchCard = (c, store) => {
      if (c.dataset.asin.endsWith('B')) throw new Error('unreadable card');
      return read(c, store);
    };
  };
  await open([card('A', 50), card('B', 40), card('C', 30)], breakB);
  await sort('pct');
  assert.equal(shown(), 'C B A');
  for (const c of cards()) {
    const id = c.dataset.asin.slice(-1);
    c.replaceWith(fragment(card(id, price[id])));
  }
  await wait(250);
  await sort('amazon');
  assert.equal(shown(), 'A B C');
  assert.deepEqual(takeErrors(), ['unreadable card']);
});

test('a list with a product shown twice that is drawn again while sorted keeps its order', async () => {
  const list = [card('A', 50, { sponsored: true }), card('B', 40), card('A', 50), card('C', 30)];
  await open(list);
  await sort('pct');
  refill(list);
  await wait(250);
  await sort('amazon');
  assert.equal(shown(), 'A* B A C');
});

test('both copies of a product redrawn while sorted keep their places', async () => {
  await open([card('A', 50, { sponsored: true }), card('B', 40), card('A', 50), card('C', 30)]);
  await sort('pct');
  const [sponsored, normal] = cards().filter((c) => c.dataset.asin.endsWith('A'));
  sponsored.replaceWith(fragment(card('A', 50, { sponsored: true })));
  normal.replaceWith(fragment(card('A', 50)));
  await wait(250);
  await sort('amazon');
  assert.equal(shown(), 'A* B A C');
});

test('a list element replaced by a copy of the sorted one keeps the order numbers', async () => {
  await open([card('A', 50), card('B', 40), card('C', 30)]);
  await sort('pct');
  slot().replaceWith(slot().cloneNode(true));
  await wait(250);
  await sort('amazon');
  assert.equal(shown(), 'A B C');
});

test('switching off takes the order marks away and brings the order back', async () => {
  await open([card('A', 50), card('B', 40), card('C', 30)]);
  await sort('pct');
  assert.equal(marks(), 3);
  await turn(false);
  assert.equal(marks(), 0);
  assert.equal(shown(), 'A B C');
  // What Amazon changes meanwhile counts when it is switched on again.
  slot().insertBefore(cards()[2], cards()[0]);
  await turn(true);
  assert.equal(shown(), 'C B A');
  await sort('amazon');
  assert.equal(shown(), 'C A B');
});

test('a page opened while switched off is left as Amazon made it', async () => {
  setupDom(m.searchPage({ cards: [card('A', 50)] }), 'https://www.amazon.com/s?k=x');
  DS = loadLib();
  await DS.settings.save({ enabled: false });
  const before = globalThis.document.body.innerHTML;
  DS.search.start(DS.stores.STORES['www.amazon.com']);
  assert.equal(globalThis.document.body.innerHTML, before);
});

test('switching off while Amazon has taken the list away leaves nothing behind', async () => {
  await open([card('A', 50), card('B', 40)]);
  await sort('pct');
  const list = slot();
  const parent = list.parentElement;
  list.remove();
  await turn(false);
  assert.equal(globalThis.document.querySelector('.ds-strip'), null);
  parent.append(list);
  assert.equal(shown(), 'A B');
  assert.equal(marks(), 0);
  assert.equal(globalThis.document.querySelectorAll('.ds-ui').length, 0);
});
