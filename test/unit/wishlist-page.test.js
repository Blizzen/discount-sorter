'use strict';

// The wishlist parts on a made-up list: ordering, imported items and the request limit of
// "Load the whole list". Requests are answered here; nothing reaches the network.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib, takeErrors } = require('../support/dom.js');
const m = require('../support/markup.js');

const items = [
  m.wishlistItem({ id: 'I1', asin: 'B0WISH0001', title: 'One', price: 30 }),
  m.wishlistItem({
    id: 'I2',
    asin: 'B0WISH0002',
    title: 'Two',
    price: 20,
    drop: { pct: 20, was: 25 },
  }),
  m.wishlistItem({
    id: 'I3',
    asin: 'B0WISH0003',
    title: 'Three',
    price: 10,
    drop: { pct: 50, was: 20 },
  }),
];
setupDom(
  m.wishlistPage({ items, more: '/hz/wishlist/slv/items?paginationToken=t0' }),
  'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST',
);
const DS = loadLib();
const US = DS.stores.STORES['www.amazon.com'];

const ids = () =>
  [...globalThis.document.querySelectorAll('#g-items > li[data-itemid]')].map((li) =>
    li.getAttribute('data-itemid'),
  );

// An item whose reading throws, as an unexpected Amazon layout might.
const readWishlistItem = DS.card.readWishlistItem;
DS.card.readWishlistItem = (li, store) => {
  if (li.getAttribute('data-itemid') === 'I1') throw new Error('unreadable item');
  return readWishlistItem(li, store);
};

// Each request returns one new item and a link to more, so the list never ends.
let requests = 0;
DS.sleep = () => Promise.resolve();
DS.env.fetchSameOrigin = async (url) => {
  requests += 1;
  const id = `N${requests}`;
  const extra =
    requests === 1
      ? `<a href="javascript:alert(1)" onclick="alert(2)">x</a><script>alert(3)</script>`
      : '';
  const item = m
    .wishlistItem({ id, asin: `B0WISHN${String(requests).padStart(3, '0')}`, title: id, price: 5 })
    .replace(
      '<span class="a-list-item">',
      `<span class="a-list-item" onmouseover="alert(4)">${extra}`,
    );
  return {
    ok: true,
    status: 200,
    url: new URL(url, globalThis.location.href).href,
    text: m.wishlistMore({
      items: [item],
      more: `/hz/wishlist/slv/items?paginationToken=t${requests}`,
    }),
  };
};

DS.wishlist.start(US);

test('an item that cannot be read stays in place and never breaks the order', async () => {
  await DS.settings.save({ wishlistOrder: 'dropPct' });
  DS.wishlist.apply();
  DS.wishlist.apply();
  assert.deepEqual(ids(), ['I1', 'I3', 'I2']);
  const list = globalThis.document.querySelector('#g-items');
  assert.equal(list.textContent.includes('undefined'), false);
  await DS.settings.save({ wishlistOrder: 'list' });
  DS.wishlist.apply();
  assert.deepEqual(ids(), ['I1', 'I2', 'I3']);
  assert.deepEqual(takeErrors(), ['unreadable item']);
});

test('after the request limit, the list says more remain and the button still works', async () => {
  await DS.wishlist.loadAll();
  assert.equal(requests, 40);
  const note = globalThis.document.querySelector('.ds-scan-note');
  assert.equal(
    note.textContent,
    '43 items loaded. More remain: select Load the whole list again to load more.',
  );
  const button = [...globalThis.document.querySelectorAll('.ds-wishlist-strip button')].find(
    (b) => b.textContent === 'Load the whole list',
  );
  assert.equal(button.disabled, false);
  await DS.wishlist.loadAll();
  assert.equal(requests, 80);
});

test('imported items lose scripts, inline handlers and javascript: addresses', () => {
  const li = globalThis.document.querySelector('li[data-itemid="N1"]');
  assert.ok(li);
  assert.equal(li.querySelector('script'), null);
  for (const n of [li, ...li.querySelectorAll('*')]) {
    for (const attr of n.attributes) {
      assert.equal(/^on/i.test(attr.name), false, `${n.tagName} keeps ${attr.name}`);
      assert.equal(/javascript/i.test(attr.value), false, `${n.tagName} keeps ${attr.value}`);
    }
  }
});
