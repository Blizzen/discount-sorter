'use strict';

// "Add next 3 pages" on a made-up page. Requests are answered here; nothing reaches the network.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');
const m = require('../support/markup.js');

const typical = { label: 'Typical:', amount: 60 };
const card = (asin, extra) => m.searchCard({ asin, price: 50, ref: typical, ...extra });
const pageHtml = (page, cards) => m.searchPage({ query: 'x', page, cards });

let DS;
let requests;
let answer;

function open(cards) {
  setupDom(pageHtml(1, cards), 'https://www.amazon.com/s?k=x');
  DS = loadLib();
  requests = [];
  DS.sleep = () => Promise.resolve();
  DS.env.fetchSameOrigin = async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    requests.push(page);
    return { ok: true, status: 200, url, text: pageHtml(page, await answer(page)) };
  };
  DS.search.start(DS.stores.STORES['www.amazon.com']);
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
