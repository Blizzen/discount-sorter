'use strict';

// Rare things a page can do to the results while they are sorted or while pages are being added.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment, takeErrors } = require('../support/dom.js');
const m = require('../support/markup.js');

const wait = stopClock();
const card = (id, price) =>
  m.searchCard({ asin: 'B0TEST000' + id, price, ref: { label: 'Typical:', amount: 60 } });
const slot = () => globalThis.document.querySelector('.s-main-slot');
const cards = () => [...slot().children].filter((c) => c.matches(DS.card.CARD_SEL));
const shown = () =>
  cards()
    .map((c) => c.dataset.asin.slice(-1))
    .join(' ');
const note = () => DS.search.controls().scanArea.textContent;
let DS;
let answer;
let passes;

async function open(list) {
  setupDom(m.searchPage({ query: 'x', cards: list }), 'https://www.amazon.com/s?k=x');
  DS = loadLib();
  await DS.settings.save({ hideSponsored: false });
  DS.sleep = () => Promise.resolve();
  DS.env.fetchSameOrigin = async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    const found = await answer(page);
    return { ok: true, status: 200, url, text: m.searchPage({ query: 'x', page, cards: found }) };
  };
  passes = 0;
  const { summarize } = DS.order;
  DS.order.summarize = (...args) => {
    passes += 1;
    return summarize(...args);
  };
  DS.search.start(DS.stores.STORES['www.amazon.com']);
  await wait(50);
}
async function sort(order) {
  await DS.settings.save({ order });
  DS.search.apply();
}

test('a list that is out of the page for a moment does not throw the scan away', async () => {
  answer = (page) => {
    if (page === 3) {
      const list = slot();
      const parent = list.parentElement;
      list.remove();
      setTimeout(() => parent.append(list), 30);
    }
    return [card(page, 50)];
  };
  await open([card('A', 50)]);
  await DS.scan.start();
  await wait(300);
  assert.equal(shown(), 'A 2');
  assert.match(note(), /Added page 2/);
  // Page 3 has no list to go into.
  assert.match(takeErrors().join(), /^Cannot read properties of null \(reading 'insertBefore'\)$/);
});

test("Amazon's own sort by price, applied in place, is the order to go back to", async () => {
  await open([card('A', 50), card('B', 40), card('C', 30)]);
  await sort('price');
  globalThis.window.history.pushState({}, '', '/s?k=x&s=price-asc-rank');
  cards().forEach((c) => c.remove());
  for (const html of [card('C', 30), card('B', 40), card('A', 50)]) {
    slot().lastElementChild.before(fragment(html));
  }
  await wait(250);
  await sort('amazon');
  assert.equal(shown(), 'C B A');
});

test('a page that keeps taking everything out of the cards causes no endless work', async () => {
  answer = (page) => [card(page, 50)];
  await open([card('A', 50)]);
  await DS.scan.start();
  const strip = () =>
    cards().forEach((c) => c.querySelectorAll('.ds-ui').forEach((n) => n.remove()));
  const script = new globalThis.MutationObserver(strip);
  script.observe(slot(), { childList: true, subtree: true });
  strip();
  await wait(3000);
  passes = 0;
  await wait(2000);
  script.disconnect();
  assert.ok(passes <= 2, `${passes} passes in 2 s`);
});

test('a card that is redrawn quickly for a while has its badge afterwards', async () => {
  await open([card('A', 50)]);
  for (let i = 0; i < 16; i++) {
    cards()[0].replaceChildren(...fragment(card('A', 50)).childNodes);
    await wait(250);
  }
  await wait(1500);
  assert.equal(!!cards()[0].querySelector('.ds-badge'), true);
});

test('all cards redrawn where they are, one for another product, keep the order', async () => {
  await open([card('A', 50), card('B', 40), card('C', 30), card('D', 20)]);
  await sort('pct');
  const price = { A: 50, C: 30, D: 20 };
  for (const c of cards()) {
    const id = c.dataset.asin.slice(-1);
    c.replaceWith(fragment(id === 'B' ? card('N', 45) : card(id, price[id])));
  }
  await wait(250);
  await sort('amazon');
  assert.equal(shown().replace(' N', ''), 'A C D');
});
