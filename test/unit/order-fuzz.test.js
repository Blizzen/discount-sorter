'use strict';

// Random changes by the page and by the user, one after another, on a made-up search page and
// a made-up wishlist. Whatever happened, going back to the page's own order must give the order
// that the page itself used last. The sequence is fixed, so a failure can be repeated.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

const STEPS = 250;

const pages = {
  search: {
    url: 'https://www.amazon.com/s?k=x',
    open: () => m.searchPage({ query: 'x' }),
    html: (item) =>
      m.searchCard({ ...item, ref: { label: 'Typical:', amount: 60 }, title: 'Made-up' }),
    list: '.s-main-slot',
    setting: 'order',
    orders: ['amazon', 'pct', 'saved', 'price'],
  },
  wishlist: {
    url: 'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST',
    open: () => m.wishlistPage({ items: [] }),
    html: ({ asin, price, id }) =>
      m.wishlistItem({ id, asin, price, title: 'Made-up', drop: price && { pct: 10, was: 60 } }),
    list: '#g-items',
    setting: 'wishlistOrder',
    orders: ['list', 'dropPct', 'dropSaved', 'pct'],
  },
};

async function run(name, seed) {
  const page = pages[name];
  setupDom(page.open(), page.url);
  const DS = loadLib();
  const random = (n) => (seed = (seed * 16807) % 2147483647) % n;
  const pick = (list) => list[random(list.length)];

  const list = () => globalThis.document.querySelector(page.list);
  const cards = () =>
    [...list().children].filter((c) => c.matches(`${DS.card.CARD_SEL}, li[data-itemid]`));
  const append = (el) =>
    name === 'search' ? list().lastElementChild.before(el) : list().append(el);

  let count = 0;
  const draw = (item) => {
    item.el = fragment(page.html(item));
    return item.el;
  };
  const newItem = () => {
    count += 1;
    return {
      id: `I${count}`,
      asin: 'B0' + (10000000 + count),
      price: random(8) ? 10 + random(50) : null,
      sponsored: !random(4),
    };
  };
  // Sometimes a product that is there already, as the other kind of result.
  const anyItem = (from) => {
    const item = newItem();
    const twin = from.length && !random(4) && pick(from);
    return twin ? { ...item, ...twin, id: item.id, sponsored: !twin.sponsored } : item;
  };

  let own = []; // the page's own order
  let order = page.orders[0];
  const log = [];
  const apply = () => DS[name].apply();
  const check = () =>
    assert.deepEqual(
      cards().map((c) => own.findIndex((item) => item.el === c)),
      own.map((item, i) => i),
      `wrong order after: ${log.slice(-6).join(', ')}`,
    );

  /** Fills the list with other items, in one or more parts. */
  const refill = (items) => {
    cards().forEach((c) => c.remove());
    own = [];
    const size = random(2) ? items.length : 1 + random(3);
    for (let i = 0; i < items.length; i += size) {
      for (const item of items.slice(i, i + size)) {
        append(draw(item));
        own.push(item);
      }
      if (i + size < items.length) apply();
    }
  };

  const steps = {
    async sort() {
      order = random(3) ? pick(page.orders) : page.orders[0];
      await DS.settings.save({ [page.setting]: order });
    },
    redrawSome() {
      for (let n = random(3); n >= 0; n--) {
        const item = pick(own);
        const old = item.el;
        old.replaceWith(draw(item));
      }
    },
    redrawAll() {
      for (const c of cards()) c.replaceWith(draw(own.find((item) => item.el === c)));
    },
    remove() {
      if (own.length < 4) return;
      const [item] = own.splice(random(own.length), 1);
      item.el.remove();
    },
    insert() {
      const item = anyItem(own);
      const at = random(own.length);
      if (order === page.orders[0]) {
        own[at].el.before(draw(item));
        own.splice(at, 0, item);
      } else {
        // While sorted, a new item comes last.
        append(draw(item));
        own.push(item);
      }
    },
    move() {
      if (order !== page.orders[0]) return;
      const [item] = own.splice(random(own.length), 1);
      const at = random(own.length);
      own[at].el.before(item.el);
      own.splice(at, 0, item);
    },
    newList() {
      const items = [newItem()];
      for (const item of own) if (!random(3)) items.splice(random(items.length + 1), 0, item);
      while (items.length < 5) items.splice(random(items.length + 1), 0, anyItem(items));
      refill(items);
    },
    sameList() {
      refill(own);
    },
    copyList() {
      const before = cards();
      list().replaceWith(list().cloneNode(true));
      const after = cards();
      for (const item of own) item.el = after[before.indexOf(item.el)];
    },
    async offAndOn() {
      apply();
      await DS.settings.save({ enabled: false });
      apply();
      check();
      assert.equal(globalThis.document.querySelectorAll('[data-ds-order]').length, 0);
      await DS.settings.save({ enabled: true });
    },
  };

  DS[name].start(DS.stores.STORES['www.amazon.com']);
  refill([newItem(), newItem(), newItem(), newItem(), newItem()]);
  apply();
  for (let i = 0; i < STEPS; i++) {
    const step = pick(Object.keys(steps));
    await steps[step]();
    log.push(step === 'sort' ? `sort by ${order}` : step);
    apply();
    if (order === page.orders[0]) check();
  }
  await DS.settings.save({ enabled: false });
  apply();
  check();
}

test('search: whatever changes, the page gets its own order back', () => run('search', 11));

test('wishlist: whatever changes, the page gets its own order back', () => run('wishlist', 12));
