'use strict';

// Rare things a page can do to a wishlist while it loads or while the extension is switched off.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');
const m = require('../support/markup.js');

const item = (n) =>
  m.wishlistItem({ id: `I${n}`, asin: `B0WISH000${n}`, title: `Item ${n}`, price: 9 });
const list = () => globalThis.document.querySelector('#g-items');
const ids = () => [...list().children].map((li) => li.getAttribute('data-itemid'));
const loadButton = () =>
  [...globalThis.document.querySelectorAll('.ds-wishlist-strip button')].find(
    (b) => b.textContent === 'Load the whole list',
  );
const note = () => globalThis.document.querySelector('.ds-scan-area').textContent;
let DS;

function open() {
  setupDom(
    m.wishlistPage({ items: [item(1), item(2)], more: '/more?t=0' }),
    'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST',
  );
  DS = loadLib();
  DS.sleep = () => Promise.resolve();
  DS.wishlist.start(DS.stores.STORES['www.amazon.com']);
}

test('no items are lost when Amazon replaces the list while the rest is loading', async () => {
  open();
  let requests = 0;
  DS.env.fetchSameOrigin = async (url) => {
    requests += 1;
    if (requests === 1) {
      const next = list().cloneNode(false);
      next.innerHTML = item(1) + item(2);
      list().replaceWith(next);
    }
    const last = url.endsWith('t=1');
    const text = m.wishlistMore({ items: [item(last ? 4 : 3)], more: last ? null : '/more?t=1' });
    return { ok: true, url, text };
  };
  await DS.wishlist.loadAll();
  assert.match(note(), /^Stopped\. 2 items loaded\./);
  assert.equal(loadButton().disabled, false);
  await DS.wishlist.loadAll();
  assert.deepEqual(ids(), ['I1', 'I2', 'I3', 'I4']);
  assert.match(note(), /^Loaded the whole list: 4 items\./);
});

test('an item put back after switching off carries nothing of the extension', async () => {
  open();
  const li = list().firstElementChild;
  li.remove();
  await DS.settings.save({ enabled: false });
  DS.wishlist.apply();
  list().prepend(li);
  assert.equal(globalThis.document.querySelectorAll('.ds-ui, [data-ds-order]').length, 0);
});
