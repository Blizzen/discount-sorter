'use strict';

// What search results and wishlists have in common: items that the page takes out, switching off
// while some are out, and what an older copy of the add-on has left in the page.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

const wait = stopClock();

const pages = {
  search: {
    url: 'https://www.amazon.com/s?k=x',
    html: (items) => m.searchPage({ query: 'x', cards: items }),
    item: (n, price) =>
      m.searchCard({ asin: `B0TEST000${n}`, price, ref: { label: 'Typical:', amount: 60 } }),
    list: '.s-main-slot',
    itemSel: '[data-component-type="s-search-result"]',
    setting: 'order',
    own: 'amazon',
    sorted: 'pct',
    onlyDiscounted: { minPct: 10 },
    count: (n) =>
      `${n} results on this page · 0 sponsored hidden · best deal −${n === 3 ? 50 : 33}%`,
  },
  wishlist: {
    url: 'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST',
    html: (items) => m.wishlistPage({ items }),
    item: (n, price) =>
      m.wishlistItem({
        id: `I${n}`,
        asin: `B0TEST000${n}`,
        title: `Item ${n}`,
        price,
        drop: price < 60 ? { pct: Math.round((1 - price / 60) * 100), was: 60 } : null,
      }),
    list: '#g-items',
    itemSel: 'li[data-itemid]',
    setting: 'wishlistOrder',
    own: 'list',
    sorted: 'dropPct',
    onlyDiscounted: { wishlistDiscountedOnly: true },
    count: (n) => `${n} items · ${n - 1} discounted · biggest drop −${n === 3 ? 50 : 33}%`,
  },
};
const LEFT = '.ds-ui, .ds-hidden, .ds-dimmed, [data-ds-order]';

for (const [name, page] of Object.entries(pages)) {
  let DS;
  const all = (sel) => [...globalThis.document.querySelectorAll(sel)];
  const list = () => all(page.list)[0];
  const items = () => [...list().children].filter((c) => c.matches(page.itemSel));
  const item = (n) => items().find((c) => c.outerHTML.includes(`B0TEST000${n}`));
  const shown = () =>
    items()
      .map((c) => c.outerHTML.match(/B0TEST000(\d)/)[1])
      .join(' ');
  const status = () => all('.ds-strip .ds-status')[0].textContent;

  async function begin(settings = {}) {
    DS = loadLib();
    DS.history.loadYearLow = async () => ({ status: 'none' });
    await DS.settings.save({ hideSponsored: true, ...settings });
    DS[name].start(DS.stores.STORES['www.amazon.com']);
  }
  /** Item 1 has no discount, item 2 has 33% and item 3 has 50%. */
  async function open(settings) {
    setupDom(page.html([page.item(1, 60), page.item(2, 40), page.item(3, 30)]), page.url);
    await begin(settings);
  }
  async function set(settings) {
    await DS.settings.save(settings);
    DS[name].apply();
  }
  /** The add-on is updated: the page stays as it is, but what the old copy listened to is dead. */
  async function update(settings, change = () => {}) {
    setupDom(globalThis.document.documentElement.outerHTML, page.url);
    change();
    await begin(settings);
  }

  test(`${name}: the count follows when items are only taken out`, async () => {
    await open();
    assert.equal(status(), page.count(3));
    item(3).remove();
    await wait(250);
    assert.equal(status(), page.count(2));
  });

  test(`${name}: an item taken out and drawn again later keeps its place in the page's order`, async () => {
    await open({ [page.setting]: page.sorted });
    assert.equal(shown(), '3 2 1');
    item(2).remove();
    await wait(500);
    assert.equal(status(), page.count(3).replace(/^3/, 2).replace('2 discounted', '1 discounted'));
    item(1).after(fragment(page.item(2, 40)));
    await wait(250);
    assert.equal(status(), page.count(3));
    await set({ [page.setting]: page.own });
    assert.equal(shown(), '1 2 3');
  });

  test(`${name}: switching off cleans items that the page took out, also some time ago`, async () => {
    await open({ [page.setting]: page.sorted, ...page.onlyDiscounted });
    const [three, two, one] = items();
    assert.ok(one.classList.contains('ds-hidden'));
    one.remove();
    two.remove();
    await wait(250);
    DS[name].apply();
    three.remove();
    await set({ enabled: false });
    list().prepend(one, two, three);
    assert.equal(all(LEFT).length, 0);
  });

  test(`${name}: after an update of the add-on, its new copy takes over`, async () => {
    await open({ [page.setting]: page.sorted, ...page.onlyDiscounted });
    item(3).querySelector('.ds-badge').click();
    assert.equal(all('.ds-pop').length, 1);
    const badges = all('.ds-badges').length;

    await update({ [page.setting]: page.sorted });
    assert.equal(all('.ds-strip').length, 1);
    assert.equal(all('.ds-pop').length, 0);
    assert.equal(all('.ds-hidden').filter((n) => n.matches(page.itemSel)).length, 0);
    assert.equal(all('.ds-badges').length, badges);
    for (const button of all('.ds-badge')) {
      button.click();
      assert.equal(all('.ds-pop').length, 1);
      assert.equal(button.getAttribute('aria-expanded'), 'true');
    }
    assert.equal(shown(), '3 2 1');
    const order = all('.ds-strip select')[0];
    order.value = page.own;
    order.dispatchEvent(new globalThis.Event('change'));
    assert.equal(shown(), '1 2 3');
  });

  test(`${name}: after an update, a list that was sorted is given back when switched off`, async () => {
    await open({ [page.setting]: page.sorted });
    await update({ enabled: false });
    assert.equal(shown(), '1 2 3');
    assert.equal(all(LEFT).length, 0);
  });

  test(`${name}: after an update, an unsorted list keeps an item that the page put in meanwhile`, async () => {
    await open();
    await update({}, () => item(2).before(fragment(page.item(4, 45))));
    assert.equal(shown(), '1 4 2 3');
    await set({ [page.setting]: page.sorted });
    assert.equal(shown(), '3 2 4 1');
    await set({ [page.setting]: page.own });
    assert.equal(shown(), '1 4 2 3');
  });

  test(`${name}: an item without a price causes no more work after many quick passes`, async () => {
    await open();
    list().prepend(fragment(page.item(4, null)));
    let passes = 0;
    const { shown: original } = DS.order;
    DS.order.shown = (...args) => {
      passes += 1;
      return original(...args);
    };
    for (let i = 0; i < 15; i++) DS[name].apply();
    assert.equal(passes, 15);
    assert.equal(item(4).querySelector('.ds-badges'), null);
    await wait(3000);
    assert.equal(passes, 15);
  });

  test(`${name}: prices that change right before the list is sorted are not missed`, async () => {
    await open();
    await DS.settings.save({ [page.setting]: page.sorted });
    const setPrice = (n, price) => {
      item(n).querySelector('.a-offscreen').firstChild.nodeValue = price;
    };
    setPrice(2, '$15.00');
    setPrice(3, '$45.00');
    DS[name].apply();
    assert.equal(shown(), '2 3 1');
    assert.match(item(2).querySelector('.ds-badge').textContent, /75%/);
    assert.match(item(3).querySelector('.ds-badge').textContent, /25%/);
  });
}

test('search: after an update, added results keep one page tag each', async () => {
  const page = pages.search;
  setupDom(page.html([page.item(1, 60), page.item(2, 40)]), page.url);
  const start = async () => {
    const DS = loadLib();
    await DS.settings.save({});
    DS.search.start(DS.stores.STORES['www.amazon.com']);
    return DS;
  };
  const tags = () => globalThis.document.querySelectorAll('.ds-page-tag').length;
  const card = globalThis.document.querySelector(page.itemSel);
  loadLib().scan.prepareCard(card, 2);
  await start();
  setupDom(globalThis.document.documentElement.outerHTML, page.url);
  const DS = await start();
  assert.equal(tags(), 1);
  await DS.settings.save({ enabled: false });
  DS.search.apply();
  assert.equal(tags(), 0);
});
