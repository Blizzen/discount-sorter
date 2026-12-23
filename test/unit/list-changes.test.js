'use strict';

// Rare changes in a list, the same for search results and wishlists.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment, takeErrors } = require('../support/dom.js');
const m = require('../support/markup.js');

const wait = stopClock();
const ref = { label: 'Typical:', amount: 60 };
const pages = {
  search: {
    url: 'https://www.amazon.com/s?k=x',
    html: (items) => m.searchPage({ query: 'x', cards: items }),
    item: (n, price) => m.searchCard({ asin: `B0TEST000${n}`, price, ref }),
    itemSel: '[data-component-type="s-search-result"]',
  },
  wishlist: {
    url: 'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST',
    html: (items) => m.wishlistPage({ items }),
    item: (n, price) =>
      m.wishlistItem({ id: `I${n}`, asin: `B0TEST000${n}`, title: 'Made-up', price, ref }),
    itemSel: 'li[data-itemid]',
  },
};

for (const [name, page] of Object.entries(pages)) {
  let DS;
  let passes;
  const all = (sel) => [...globalThis.document.querySelectorAll(sel)];
  const badge = (item) => item.querySelector('.ds-badge')?.textContent;
  const setPrice = (item, price) => {
    item.querySelector('.a-offscreen').firstChild.nodeValue = price;
  };
  async function open(...prices) {
    setupDom(page.html(prices.map((price, i) => page.item(i + 1, price))), page.url);
    DS = loadLib();
    passes = 0;
    const { arrange } = DS;
    DS.arrange = (...args) => {
      passes += 1;
      return arrange(...args);
    };
    DS[name].start(DS.stores.STORES['www.amazon.com']);
    await wait(200);
    return all(page.itemSel);
  }

  test(`${name}: an item that changed while it was out of the page is read again`, async () => {
    const [item, next] = await open(50, 40);
    item.remove();
    await wait(300);
    setPrice(item, '$30.00');
    next.before(item);
    await wait(300);
    assert.equal(badge(item), `${DS.MINUS}50% vs Typical`);
  });

  test(`${name}: an item that changed right before it was taken out is read again`, async () => {
    const [item, next] = await open(50, 40);
    setPrice(item, '$30.00');
    item.remove();
    await wait(300);
    next.before(item);
    await wait(300);
    assert.equal(badge(item), `${DS.MINUS}50% vs Typical`);
  });

  test(`${name}: an item that comes back unchanged keeps its badge`, async () => {
    const [item, next] = await open(50, 40);
    const button = item.querySelector('.ds-badge');
    item.remove();
    await wait(300);
    next.before(item);
    await wait(300);
    assert.equal(item.querySelector('.ds-badge'), button);
  });

  test(`${name}: the strip comes back when the page takes only the strip out`, async () => {
    await open(50);
    all('.ds-strip')[0].remove();
    await wait(300);
    assert.equal(all('.ds-strip').length, 1);
  });

  test(`${name}: a price that changes on a page that never rests is read again`, async () => {
    const [item, other] = await open(50, 40);
    setPrice(item, '$30.00');
    for (let i = 0; i < 40; i++) {
      other.firstElementChild.className = `x${i}`;
      await wait(50);
    }
    assert.equal(badge(item), `${DS.MINUS}50% vs Typical`);
  });

  test(`${name}: a badge that was taken away for long comes back when that ends`, async () => {
    const [item] = await open(50);
    const take = () => all('.ds-badges').forEach((row) => row.remove());
    const pageScript = new globalThis.MutationObserver(take);
    pageScript.observe(item, { childList: true, subtree: true });
    take();
    await wait(8000);
    pageScript.disconnect();
    take();
    await wait(20000);
    assert.equal(badge(item), `${DS.MINUS}17% vs Typical`);
  });

  test(`${name}: changes inside an item without a price cause no passes`, async () => {
    const [, item] = await open(50, null);
    passes = 0;
    for (let i = 0; i < 20; i++) {
      item.firstElementChild.className = `x${i}`;
      await wait(200);
    }
    assert.equal(passes, 0);
  });

  test(`${name}: the page is still watched after a pass that failed`, async () => {
    const [item] = await open(50);
    const { arrange } = DS;
    DS.arrange = () => {
      throw new Error('one bad pass');
    };
    item.after(fragment(page.item(2, 40)));
    await wait(200);
    assert.deepEqual(takeErrors(), ['one bad pass']);
    DS.arrange = arrange;
    item.after(fragment(page.item(3, 30)));
    await wait(200);
    assert.equal(all('.ds-badges').length, 3);
  });

  test(`${name}: switching off a second time also cleans what the page took out`, async () => {
    const [item, next] = await open(50, 40);
    const turn = async (enabled) => {
      await DS.settings.save({ enabled });
      DS[name].apply();
    };
    await turn(false);
    await turn(true);
    item.remove();
    await wait(300);
    DS[name].apply();
    await turn(false);
    next.before(item);
    assert.equal(all('.ds-ui, [data-ds-order]').length, 0);
  });
}
