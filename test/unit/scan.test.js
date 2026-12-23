'use strict';

// "Add next 3 pages" on a made-up page. Requests are answered here; nothing reaches the network.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, takeErrors } = require('../support/dom.js');
const m = require('../support/markup.js');

const typical = { label: 'Typical:', amount: 60 };
const card = (asin, extra) => m.searchCard({ asin, price: 50, ref: typical, ...extra });
const pageHtml = (page, cards) => m.searchPage({ query: 'x', page, cards });

const wait = stopClock();

let DS;
let requests;
let answer;
let sleep;

function open(cards) {
  setupDom(pageHtml(1, cards), 'https://www.amazon.com/s?k=x');
  DS = loadLib();
  requests = [];
  sleep = DS.sleep;
  DS.sleep = () => Promise.resolve();
  DS.env.fetchSameOrigin = async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    requests.push(page);
    return { ok: true, status: 200, url, text: pageHtml(page, await answer(page)) };
  };
  DS.search.start(DS.stores.STORES['www.amazon.com']);
}

const slot = () => globalThis.document.querySelector('.s-main-slot');
const added = () => globalThis.document.querySelectorAll('[data-ds-page]').length;
const note = () => DS.search.controls().scanArea.textContent;

/** Amazon puts a new list, of page 1 only, in the place of the old one. */
function redrawList(cards) {
  const page = new globalThis.DOMParser().parseFromString(pageHtml(1, cards), 'text/html');
  slot().replaceWith(page.querySelector('.s-main-slot'));
}

const found = (asin) => [
  ...globalThis.document.querySelectorAll(`.s-main-slot > [data-asin="${asin}"]`),
];

test('a result shown so far only as a hidden sponsored copy is still added', async () => {
  answer = (page) =>
    page === 2
      ? [card('B0SCAN0001'), card('B0SCAN0002'), card('B0SCAN0003', { sponsored: true })]
      : [card('B0SCAN0001'), card('B0SCAN0003')];
  open([card('B0SCAN0001', { sponsored: true }), card('B0SCAN0002')]);
  assert.equal(found('B0SCAN0001')[0].classList.contains('ds-hidden'), true);
  await DS.scan.start();
  assert.deepEqual(requests, [2, 3, 4]);
  const visible = (asin) => found(asin).filter((c) => !c.classList.contains('ds-hidden')).length;
  assert.equal(visible('B0SCAN0001'), 1);
  assert.equal(visible('B0SCAN0002'), 1);
  assert.equal(visible('B0SCAN0003'), 1);
});

test('results for the old search are not added when Amazon shows new results meanwhile', async () => {
  answer = (page) => {
    if (page === 3) {
      globalThis.window.history.pushState({}, '', '/s?k=x&rh=p_n_made_up');
      globalThis.document.querySelectorAll('[data-ds-page]').forEach((n) => n.remove());
    }
    return [card(`B0SCAN020${page}`)];
  };
  open([card('B0SCAN0001')]);
  await DS.scan.start();
  assert.deepEqual(requests, [2, 3]);
  assert.equal(globalThis.document.querySelectorAll('[data-ds-page]').length, 0);
  // The new search can be added to from the start.
  assert.equal(DS.search.controls().scan.disabled, false);
  assert.equal(DS.search.controls().scanArea.textContent, '');
});

test('switching off stops the scan and takes the page tags away', async () => {
  answer = async (page) => {
    if (page === 3) {
      await DS.settings.save({ enabled: false });
      DS.search.apply();
    }
    return [card(`B0SCAN030${page}`)];
  };
  open([card('B0SCAN0001')]);
  await DS.scan.start();
  assert.deepEqual(requests, [2, 3]);
  assert.equal(globalThis.document.querySelectorAll('.ds-ui').length, 0);
  assert.equal(found('B0SCAN0303').length, 0);
  await DS.settings.save({ enabled: true });
  DS.search.apply();
  assert.equal(found('B0SCAN0302')[0].querySelector('.ds-page-tag').textContent, 'p.2');
  assert.equal(DS.search.controls().scan.disabled, false);
});

test('switching off stops the scan even while Amazon has taken the list away', async () => {
  answer = async (page) => {
    if (page === 2) {
      slot().remove();
      await DS.settings.save({ enabled: false });
      DS.search.apply();
    }
    return [card(`B0SCAN040${page}`)];
  };
  open([card('B0SCAN0001')]);
  await DS.scan.start();
  assert.deepEqual(requests, [2]);
  assert.equal(globalThis.document.querySelector('.ds-strip'), null);
});

test('tracking parts added to the address, or another order, do not end the scan', async () => {
  const addresses = {
    2: '/s?k=x&i=tools&qid=123&crid=1&sprefix=x&dib=a&dib_tag=se',
    3: '/s/ref=sr_pg_1?pf_rd_p=1&i=tools&ref_=y&pd_rd_w=2&k=x&ref=sr_nr_1',
  };
  answer = (page) => {
    if (addresses[page]) globalThis.window.history.replaceState({}, '', addresses[page]);
    return [card(`B0SCAN050${page}`)];
  };
  open([card('B0SCAN0001')]);
  globalThis.window.history.replaceState({}, '', '/s?k=x&i=tools');
  await DS.scan.start();
  assert.deepEqual(requests, [2, 3, 4]);
  assert.equal(added(), 3);
  globalThis.window.history.replaceState({}, '', '/s?k=x&i=tools&qid=456');
  DS.search.apply();
  assert.equal(DS.search.controls().scan.disabled, true);
  assert.match(note(), /Added pages 2 to 4/);
  globalThis.window.history.replaceState({}, '', '/s?k=x&i=garden');
  DS.search.apply();
  assert.equal(DS.search.controls().scan.disabled, false);
  assert.equal(note(), '');
});

test('when Amazon draws the list again without the added results, the count starts again', async () => {
  answer = (page) => [card(`B0SCAN060${page}`)];
  open([card('B0SCAN0001')]);
  await DS.scan.start();
  assert.equal(DS.search.controls().scan.disabled, true);
  redrawList([card('B0SCAN0001')]);
  await wait(250);
  assert.equal(DS.search.controls().scan.disabled, false);
  assert.equal(note(), '');
  await DS.scan.start();
  assert.deepEqual(requests, [2, 3, 4, 2, 3, 4]);
  assert.equal(added(), 3);
  assert.match(note(), /Added pages 2 to 4: 3 more results/);
});

test('to another search and back during one request: the scan stops and starts afresh', async () => {
  answer = (page) => {
    if (page === 3 && requests.length === 2) {
      globalThis.window.history.pushState({}, '', '/s?k=y');
      globalThis.window.history.pushState({}, '', '/s?k=x');
      redrawList([card('B0SCAN0001')]);
    }
    return [card(`B0SCAN070${page}`)];
  };
  open([card('B0SCAN0001')]);
  await DS.scan.start();
  assert.deepEqual(requests, [2, 3]);
  assert.equal(added(), 0);
  assert.equal(DS.search.controls().scan.disabled, false);
  assert.equal(note(), '');
  await DS.scan.start();
  assert.deepEqual(requests, [2, 3, 2, 3, 4]);
  assert.equal(added(), 3);
});

test('a list drawn again while the scan waits stops it at once', async () => {
  answer = (page) => [card(`B0SCAN080${page}`)];
  open([card('B0SCAN0001')]);
  DS.sleep = (ms, signal) => sleep(60000, signal);
  const run = DS.scan.start();
  await wait(50);
  assert.equal(added(), 1);
  redrawList([card('B0SCAN0001')]);
  await wait(250);
  await run;
  assert.deepEqual(requests, [2]);
  assert.equal(DS.search.controls().scan.disabled, false);
  assert.equal(DS.search.controls().scan.hasAttribute('aria-busy'), false);
  assert.equal(note(), '');
});

test('a loaded page whose link to the next one cannot be read is not added and not counted', async () => {
  answer = (page) => [card(`B0SCAN000${page}`)];
  open([card('B0SCAN0001')]);
  const { fetchSameOrigin } = DS.env;
  DS.env.fetchSameOrigin = async (url) => {
    const res = await fetchSameOrigin(url);
    const link = /href="[^"]*"( class="[^"]*s-pagination-next)/;
    return { ...res, text: res.text.replace(link, 'href="https://made-up:port/"$1') };
  };
  await DS.scan.start();
  assert.equal(takeErrors().length, 1);
  assert.match(note(), /^A page could not be loaded, so the scan stopped\. No pages added\./);
  assert.equal(added(), 0);
  DS.env.fetchSameOrigin = fetchSameOrigin;
  await DS.scan.start();
  assert.deepEqual(requests, [2, 2, 3, 4]);
  assert.match(note(), /^Added pages 2 to 4: 3 more results/);
});
