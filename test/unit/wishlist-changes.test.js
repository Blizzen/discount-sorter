'use strict';

// A made-up wishlist that the user reorders, and what switching the extension off undoes.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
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
const wait = stopClock();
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

async function sort(order) {
  await DS.settings.save({ wishlistOrder: order });
  DS.wishlist.apply();
}
async function turn(enabled) {
  await DS.settings.save({ enabled });
  DS.wishlist.apply();
}
/** Amazon fills the same list element with these items. */
const refill = (items) => ul().replaceChildren(...items.map((html) => fragment(html)));
const marks = () => globalThis.document.querySelectorAll('[data-ds-order]').length;

test('switching off takes the order marks away', async () => {
  await turn(true);
  assert.equal(marks(), 4);
  await turn(false);
  assert.equal(marks(), 0);
  await turn(true);
});

test('items put in another order by Amazon while sorted: that order comes back', async () => {
  await sort('dropPct');
  refill([item(2, 20, 25), item(1, 30), item(3, 10, 20)]);
  await wait(300);
  assert.deepEqual(ids(), ['I3', 'I2', 'I1']);
  await sort('list');
  assert.deepEqual(ids(), ['I2', 'I1', 'I3']);
});

test('every item redrawn where it is while sorted: the old order comes back', async () => {
  await sort('dropPct');
  assert.deepEqual(ids(), ['I3', 'I2', 'I1']);
  refill([item(3, 10, 20), item(2, 20, 25), item(1, 30)]);
  await wait(300);
  await sort('list');
  assert.deepEqual(ids(), ['I2', 'I1', 'I3']);
});

test('a list element replaced by a copy of the sorted one keeps the order numbers', async () => {
  await sort('dropPct');
  ul().replaceWith(ul().cloneNode(true));
  await wait(300);
  await sort('list');
  assert.deepEqual(ids(), ['I2', 'I1', 'I3']);
});

const loadButton = () =>
  [...globalThis.document.querySelectorAll('.ds-wishlist-strip button')].find(
    (b) => b.textContent === 'Load the whole list',
  );

test('when loading ends, focus moves only if it was on Cancel, and nothing scrolls', async () => {
  const { document } = globalThis;
  const button = loadButton();
  let options;
  button.focus = (o) => {
    options = o;
    globalThis.HTMLElement.prototype.focus.call(button, o);
  };
  DS.env.fetchSameOrigin = async (url) => ({ ok: false, url, text: '' });
  await DS.wishlist.loadAll();
  assert.equal(document.activeElement === button, true);
  assert.deepEqual(options, { preventScroll: true });

  const badge = document.querySelector('.ds-badge');
  DS.env.fetchSameOrigin = async (url) => {
    badge.focus();
    return { ok: false, url, text: '' };
  };
  await DS.wishlist.loadAll();
  assert.equal(document.activeElement === badge, true);
});

test('switching off while Amazon has taken the list away stops loading', async () => {
  let requests = 0;
  DS.env.fetchSameOrigin = async (url) => {
    requests += 1;
    ul().remove();
    await turn(false);
    return { ok: true, url, text: m.wishlistMore({ items: [item(9, 5)], more: url }) };
  };
  await DS.wishlist.loadAll();
  assert.equal(requests, 1);
  assert.equal(globalThis.document.querySelector('.ds-strip'), null);
});

test('a list opened while switched off is left as Amazon made it', async () => {
  setupDom(m.wishlistPage({ items: [item(1, 30)] }), globalThis.location.href);
  const fresh = loadLib();
  await fresh.settings.save({ enabled: false });
  const before = globalThis.document.body.innerHTML;
  fresh.wishlist.start(fresh.stores.STORES['www.amazon.com']);
  assert.equal(globalThis.document.body.innerHTML, before);
});
