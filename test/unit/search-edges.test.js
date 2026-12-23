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
let requests;
let sleep;

async function open(list) {
  setupDom(m.searchPage({ query: 'x', cards: list }), 'https://www.amazon.com/s?k=x');
  DS = loadLib();
  await DS.settings.save({ hideSponsored: false });
  requests = [];
  sleep = DS.sleep;
  DS.sleep = () => Promise.resolve();
  DS.env.fetchSameOrigin = async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    requests.push(page);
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

/** Page 3 arrives while the list is out of the page. Returns a function that puts it back. */
async function openWithoutList() {
  let back;
  answer = (page) => {
    if (page === 3 && !back) {
      const list = slot();
      const parent = list.parentElement;
      list.remove();
      back = () => parent.append(list);
    }
    return [card(page, 50)];
  };
  await open([card('A', 50)]);
  DS.sleep = sleep;
  DS.scan.start();
  while (!back) await wait(10);
  return back;
}

test('a page that arrives while the list is out of the page is added once it is back', async () => {
  const back = await openWithoutList();
  await wait(4500);
  assert.match(note(), /^Loading page 3 \(2 of 3\)…/);
  back();
  await wait(5000);
  assert.equal(shown(), 'A 2 3 4');
  assert.match(note(), /^Added pages 2 to 4: 3 more results/);
  assert.deepEqual(requests, [2, 3, 4]);
});

test('when the list stays out of the page, the scan says so and asks for the page again', async () => {
  const back = await openWithoutList();
  await wait(5500);
  assert.equal(
    note(),
    'The results were no longer on the page, so the scan stopped. ' +
      'Added page 2: 1 more results, tagged with their page number. Continue on page 3',
  );
  assert.equal(DS.search.controls().scan.disabled, false);
  back();
  await wait(300);
  DS.scan.start();
  await wait(5000);
  assert.deepEqual(requests, [2, 3, 3, 4]);
  assert.equal(shown(), 'A 2 3 4');
  assert.match(note(), /^Added pages 2 to 4: 3 more results/);
});

test('Cancel works while the scan waits for the list', async () => {
  const back = await openWithoutList();
  await wait(1000);
  DS.search.controls().scanArea.querySelector('button').click();
  await wait(10);
  assert.match(note(), /^Stopped\. Added page 2: .* Continue on page 3$/);
  back();
  await wait(5000);
  assert.equal(shown(), 'A 2');
});

// The second time, the scan sees the new list before the pass that its arrival causes.
for (const ms of [20, 200]) {
  test(`a new list that comes back instead after ${ms} ms ends the scan without a word`, async () => {
    await openWithoutList();
    await wait(ms);
    const html = m.searchPage({ query: 'x', cards: [card('A', 50)] });
    const page = new globalThis.DOMParser().parseFromString(html, 'text/html');
    globalThis.document.querySelector('#search').append(page.querySelector('.s-main-slot'));
    await wait(5000);
    assert.equal(shown(), 'A');
    assert.equal(note(), '');
    assert.equal(DS.search.controls().scan.disabled, false);
  });
}

test('a "Next" link that cannot be read is reported, and the button still works', async () => {
  answer = (page) => [card(page, 50)];
  await open([card('A', 50)]);
  const link = globalThis.document.querySelector('a.s-pagination-next');
  const address = link.getAttribute('href');
  link.setAttribute('href', 'https://made-up:port/');
  const { scan } = DS.search.controls();
  for (let click = 1; click <= 2; click++) {
    scan.click();
    await wait(10);
    assert.equal(note(), 'A page could not be loaded, so the scan stopped. No pages added.');
    assert.equal(scan.disabled, false);
  }
  assert.deepEqual(takeErrors(), ['Invalid URL']);
  assert.deepEqual(requests, []);
  link.setAttribute('href', address);
  scan.click();
  await wait(10);
  assert.match(note(), /^Added pages 2 to 4/);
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
