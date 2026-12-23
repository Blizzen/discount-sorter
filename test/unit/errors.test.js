'use strict';

// Unexpected errors go to the browser console, expected ones do not.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib, takeErrors } = require('../support/dom.js');
const m = require('../support/markup.js');

const US = 'www.amazon.com';

test('an error is reported once per page, and safely() returns the fallback', () => {
  setupDom();
  const DS = loadLib();
  const fail = (text) => () => {
    throw new Error(text);
  };
  assert.equal(DS.safely(fail('one'), 'fallback'), 'fallback');
  DS.safely(fail('one'));
  DS.safely(fail('two'));
  assert.deepEqual(takeErrors(), ['one', 'two']);
});

test('an address from the page does not get into the report', () => {
  setupDom();
  const DS = loadLib();
  DS.report(new TypeError('URL constructor: https://made-up:port/ is not a valid URL.'));
  assert.deepEqual(takeErrors(), ['An address on the page is not valid']);
});

test('a failed request is not reported', async () => {
  const offline = async () => {
    throw new TypeError('Failed to fetch');
  };
  setupDom(m.searchPage({ cards: [m.searchCard({ asin: 'B0TEST0001', price: 5 })] }));
  let DS = loadLib();
  DS.env.fetchSameOrigin = offline;
  DS.search.start(DS.stores.STORES[US]);
  await DS.scan.start();
  assert.match(DS.search.controls().scanArea.textContent, /^A page could not be loaded/);
  assert.deepEqual(await DS.history.loadYearLow('/dp/B0TEST0001'), { status: 'error' });

  setupDom(
    m.wishlistPage({
      items: [m.wishlistItem({ id: 'I1', asin: 'B0TEST0001', title: 'x', price: 5 })],
      more: '/more',
    }),
    `https://${US}/hz/wishlist/ls/MADEUP`,
  );
  DS = loadLib();
  DS.env.fetchSameOrigin = offline;
  DS.wishlist.start(DS.stores.STORES[US]);
  await DS.wishlist.loadAll();
  assert.match(
    globalThis.document.querySelector('.ds-scan-note').textContent,
    /^More items could not be/,
  );
  assert.deepEqual(takeErrors(), []);
});

test('page data that is not JSON is not reported', () => {
  setupDom('<script type="application/json">{ "year": oops }</script>');
  const DS = loadLib();
  assert.equal(DS.history.parseYearLow(globalThis.document, DS.stores.STORES[US], null), null);
  assert.deepEqual(takeErrors(), []);
});
