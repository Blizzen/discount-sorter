'use strict';

// A made-up wishlist that the user reorders, and what switching the extension off undoes.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');
const m = require('../support/markup.js');

const item = (n, price, was) =>
  m.wishlistItem({
    id: `I${n}`,
    asin: `B0WISH000${n}`,
    title: `Item ${n}`,
    price,
    drop: was ? { pct: Math.round((1 - price / was) * 100), was } : null,
  });

setupDom(
  m.wishlistPage({
    items: [item(1, 30), item(2, 20, 25), item(3, 10, 20)],
    more: '/hz/wishlist/slv/items?paginationToken=t0',
  }),
  'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST',
);
const DS = loadLib();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ul = () => globalThis.document.querySelector('#g-items');
const ids = () => [...ul().children].map((li) => li.getAttribute('data-itemid'));

DS.wishlist.start(DS.stores.STORES['www.amazon.com']);

test('in list order, an item the user drags stays where they dropped it', async () => {
  ul().prepend(ul().lastElementChild);
  await wait(300);
  assert.deepEqual(ids(), ['I3', 'I1', 'I2']);
  await DS.settings.save({ wishlistOrder: 'dropPct' });
  DS.wishlist.apply();
  assert.deepEqual(ids(), ['I3', 'I2', 'I1']);
  await DS.settings.save({ wishlistOrder: 'list' });
  DS.wishlist.apply();
  assert.deepEqual(ids(), ['I3', 'I1', 'I2']);
});

test('switching off stops loading, closes the pop-up and restores the list order', async () => {
  await DS.settings.save({ wishlistOrder: 'dropPct' });
  DS.wishlist.apply();
  let requests = 0;
  DS.sleep = () => Promise.resolve();
  DS.env.fetchSameOrigin = async (url) => {
    requests += 1;
    if (requests === 2) {
      DS.popover.open(globalThis.document.querySelector('.ds-badge'), () => ({
        title: 'x',
        body: [],
      }));
      await DS.settings.save({ enabled: false });
      DS.wishlist.apply();
    }
    const more = `/hz/wishlist/slv/items?paginationToken=t${requests}`;
    return { ok: true, url, text: m.wishlistMore({ items: [item(3 + requests, 5, 50)], more }) };
  };
  await DS.wishlist.loadAll();
  assert.equal(requests, 2);
  assert.equal(globalThis.document.querySelectorAll('.ds-ui').length, 0);
  assert.deepEqual(ids(), ['I3', 'I1', 'I2', 'I4']);
});
