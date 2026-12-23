'use strict';

// What happens to a badge when something changes inside its result card.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

const wait = stopClock();
const card = (price, ref = { label: 'Typical:', amount: 60 }) =>
  m.searchCard({ asin: 'B0TEST0001', price, ref });
const slot = () => globalThis.document.querySelector('.s-main-slot');
const first = () => slot().querySelector('[data-asin="B0TEST0001"]');
const badge = () => first().querySelector('.ds-badge');
const priceRow = (node) => node.querySelector('[data-cy="price-recipe"] .a-row');
let DS;

let observers;

function open(html) {
  setupDom(m.searchPage({ query: 'x', cards: [html] }), 'https://www.amazon.com/s?k=x');
  observers = [];
  const { MutationObserver } = globalThis;
  globalThis.MutationObserver = class extends MutationObserver {
    constructor(callback) {
      super(callback);
      observers.push(this);
    }
  };
  DS = loadLib();
  DS.search.start(DS.stores.STORES['www.amazon.com']);
}
function setPriceText(dollars) {
  first().querySelector('.a-offscreen').firstChild.nodeValue = `$${dollars}.00`;
  first().querySelector('.a-price-whole').firstChild.nodeValue = String(dollars);
}

test('a price changed in its own text node is read again, also in a list that came later', async () => {
  open(card(50));
  setPriceText(30);
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}50% vs Typical`);
  slot().replaceWith(slot().cloneNode(true));
  await wait(250);
  setPriceText(45);
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}25% vs Typical`);
});

test('a price shown by a class, a style or the hidden attribute is read again', async () => {
  const ways = [
    (node, hide) => node.classList.toggle('aok-hidden', hide),
    (node, hide) => (node.style.display = hide ? 'none' : ''),
    (node, hide) => (node.hidden = hide),
  ];
  for (const setHidden of ways) {
    open(card(50));
    const now = priceRow(first());
    const other = priceRow(fragment(card(30)));
    setHidden(other, true);
    now.after(other);
    await wait(250);
    assert.equal(badge().textContent, `${DS.MINUS}17% vs Typical`);
    setHidden(now, true);
    setHidden(other, false);
    await wait(250);
    assert.equal(badge().textContent, `${DS.MINUS}50% vs Typical`);
  }
});

test('outside the results, only added and removed parts are watched', () => {
  open(card(50));
  const observer = observers[0];
  const title = globalThis.document.querySelector('[data-component-type="s-result-info-bar"] span');
  title.className = 'x';
  title.firstChild.nodeValue = 'x';
  assert.equal(observer.takeRecords().length, 0);
});

test('a new title or label leaves the badge, its focus and its pop-up alone', async () => {
  open(card(50, { label: 'Ends in 09:10', amount: 60 }));
  badge().focus();
  DS.popover.open(badge(), () => ({ title: 'x', body: [] }));
  const button = badge();
  first().querySelector('h2 span').textContent = 'Another made-up title';
  const label = [...first().querySelectorAll('span')].find((n) => /^Ends in/.test(n.textContent));
  label.textContent = 'Ends in 09:09 ';
  await wait(250);
  assert.equal(badge() === button, true);
  assert.equal(DS.popover.isOpen(), true);
  DS.popover.close();
  assert.equal(globalThis.document.activeElement === button, true);
});

test('a badge that the page removes every time is not put back for ever', async () => {
  open(card(50));
  let removed = 0;
  const pageScript = new globalThis.MutationObserver(() => {
    const row = first().querySelector('.ds-badges');
    if (!row) return;
    removed += 1;
    row.remove();
  });
  pageScript.observe(slot(), { childList: true, subtree: true });
  first().querySelector('.ds-badges').remove();
  await wait(1900);
  const total = removed;
  assert.ok(total >= 5 && total <= 12, `put back ${total} times`);
  await wait(500);
  assert.equal(removed, total);
  // Once the page leaves it alone, the badge returns with the next change, and stays.
  pageScript.disconnect();
  await wait(500);
  first().firstElementChild.append(fragment('<div>In stock</div>'));
  await wait(250);
  assert.ok(badge());
  // A new price always gets a badge.
  first().querySelector('.ds-badges').remove();
  setPriceText(30);
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}50% vs Typical`);
});

test('a card that is redrawn now and then always gets its badge back', async () => {
  open(card(50));
  for (let i = 0; i < 30; i++) {
    first().replaceChildren(...fragment(card(50)).childNodes);
    await wait(2000);
    assert.ok(badge(), `redraw ${i + 1}`);
  }
});
