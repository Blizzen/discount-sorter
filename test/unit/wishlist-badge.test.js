'use strict';

// What happens to a badge when something changes inside its wishlist item.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

const wait = stopClock();
const item = (price, drop = { pct: 40, was: 50 }) =>
  m.wishlistItem({ id: 'I1', asin: 'B0WISH0001', title: 'Made-up', price, drop });
const li = () => globalThis.document.querySelector('#g-items > li');
const badge = () => li().querySelector('.ds-badge');
const dropText = () => li().querySelector('.itemPriceDrop').lastElementChild.firstChild;
let DS;

function open(html) {
  setupDom(m.wishlistPage({ items: [html] }), 'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST');
  DS = loadLib();
  DS.wishlist.start(DS.stores.STORES['www.amazon.com']);
  assert.equal(badge().textContent, `${DS.MINUS}40% since added`);
}

test('a price changed in its own text node is read again', async () => {
  open(item(30));
  li().querySelector('.a-offscreen').firstChild.nodeValue = '$25.00';
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}50% since added`);
  assert.equal(li().querySelectorAll('.ds-badges').length, 1);
});

test('a price that is shown instead of another, or drawn again, is read again', async () => {
  open(item(30));
  const now = li().querySelector('.a-price');
  const other = fragment(m.mainPrice(20));
  other.classList.add('aok-hidden');
  now.after(other);
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}40% since added`);
  now.classList.add('aok-hidden');
  other.classList.remove('aok-hidden');
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}60% since added`);
  now.parentElement.replaceChildren(fragment(m.mainPrice(45)));
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}10% since added`);
});

test('a price that only the item itself states is read again', async () => {
  open(item(30));
  li().querySelector('.a-price').remove();
  await wait(250);
  li().dataset.price = '40';
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}20% since added`);
});

test('another drop with the same price gives another badge', async () => {
  open(item(30));
  dropText().nodeValue = ' (was $60.00 when added to List)';
  await wait(250);
  assert.equal(badge().textContent, `${DS.MINUS}50% since added`);
});

test('a badge that the page removes comes back, but not for ever', async () => {
  open(item(30));
  li().querySelector('.ds-badges').remove();
  await wait(250);
  assert.ok(badge());
  await wait(1000);
  let removed = 0;
  const pageScript = new globalThis.MutationObserver(() => {
    const row = li().querySelector('.ds-badges');
    if (!row) return;
    removed += 1;
    row.remove();
  });
  pageScript.observe(li(), { childList: true, subtree: true });
  li().querySelector('.ds-badges').remove();
  await wait(1900);
  const total = removed;
  assert.ok(total >= 5 && total <= 12, `put back ${total} times`);
  await wait(500);
  assert.equal(removed, total);
  pageScript.disconnect();
});

test('a badge keeps its focus and its pop-up while nothing it shows has changed', async () => {
  open(item(30));
  const button = badge();
  button.focus();
  DS.popover.open(button, () => ({ title: 'x', body: [] }));
  // Amazon draws the price again, the same as it was, and changes the title.
  li()
    .querySelector('.a-price')
    .replaceWith(fragment(m.mainPrice(30)));
  li().querySelector('h2 a').textContent = 'Another title';
  await wait(250);
  assert.equal(badge() === button, true);
  assert.equal(DS.popover.isOpen(), true);
  DS.popover.close();
  assert.equal(globalThis.document.activeElement === button, true);
});
