'use strict';

// What search results and wishlists have in common: items that the page takes out, and
// switching off while some are out.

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

  test(`${name}: a badge that the page draws again from its own copy still works`, async () => {
    await open();
    const node = item(3);
    node.replaceChildren(...node.cloneNode(true).childNodes);
    await wait(250);
    assert.equal(node.querySelectorAll('.ds-badges').length, 1);
    node.querySelector('.ds-badge').click();
    assert.equal(all('.ds-pop').length, 1);
  });
}
