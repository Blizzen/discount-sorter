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
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  setupDom(m.searchPage({ cards: [m.searchCard({ asin: 'B0TEST0001', price: 5 })] }));
  let DS = loadLib();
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
  DS.wishlist.start(DS.stores.STORES[US]);
  await DS.wishlist.loadAll();
  assert.match(
    globalThis.document.querySelector('.ds-scan-note').textContent,
    /^More items could not be/,
  );
  assert.deepEqual(takeErrors(), []);
});

// Each part asks for a page of another site, which must not even be tried.
const others = {
  'the next search page': [
    m
      .searchPage({ cards: [m.searchCard({ asin: 'B0TEST0001', price: 5 })] })
      .replace(/href="[^"]*"( class="[^"]*s-pagination-next)/, 'href="https://example.com/"$1'),
    `https://${US}/s?k=x`,
    async (DS) => {
      DS.search.start(DS.stores.STORES[US]);
      await DS.scan.start();
      return globalThis.document.querySelector('.ds-scan-note').textContent;
    },
    /^A page could not be loaded/,
  ],
  'the rest of a wishlist': [
    m.wishlistPage({
      items: [m.wishlistItem({ id: 'I1', asin: 'B0TEST0001', title: 'x', price: 5 })],
      more: 'https://example.com/more',
    }),
    `https://${US}/hz/wishlist/ls/MADEUP`,
    async (DS) => {
      DS.wishlist.start(DS.stores.STORES[US]);
      await DS.wishlist.loadAll();
      return globalThis.document.querySelector('.ds-scan-note').textContent;
    },
    /^More items could not be loaded/,
  ],
  'a product page': [
    undefined,
    undefined,
    async (DS) => (await DS.history.loadYearLow('https://example.com/dp/B0TEST0001')).status,
    /^error$/,
  ],
};
for (const [name, [html, url, act, says]] of Object.entries(others)) {
  test(`${name} on another site is refused, and that is reported`, async () => {
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
    };
    setupDom(html, url);
    assert.match(await act(loadLib()), says);
    assert.equal(requests, 0);
    assert.deepEqual(takeErrors(), ['Only same-site requests are allowed']);
  });
}

test('page data that is not JSON is not reported', () => {
  setupDom('<script type="application/json">{ "year": oops }</script>');
  const DS = loadLib();
  assert.equal(DS.history.parseYearLow(globalThis.document, DS.stores.STORES[US], null), null);
  assert.deepEqual(takeErrors(), []);
});

test('a request is never sent on to another site', async () => {
  setupDom();
  const DS = loadLib();
  let mode;
  globalThis.fetch = async (url, options) => {
    ({ mode } = options);
    return { ok: true, url, text: async () => '' };
  };
  await DS.env.fetchSameOrigin('/s?k=x');
  assert.equal(mode, 'same-origin');
});
