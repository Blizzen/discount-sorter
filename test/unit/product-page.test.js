'use strict';

// The "Explain this price" card on a made-up product page that changes after it has loaded.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

setupDom(
  m.productPage({ price: 30, ref: { label: 'Typical price:', amount: 40 } }),
  'https://www.amazon.com/dp/B0TEST0002',
);
const DS = loadLib();
const wait = stopClock();

DS.product.start(DS.stores.STORES['www.amazon.com']);
const toggle = () => globalThis.document.querySelector('.ds-card-toggle');
const body = () => globalThis.document.querySelector('.ds-card-body');

test('a 1-year low that Amazon adds after loading is shown when the card is opened', async () => {
  globalThis.document
    .querySelector('#apex_desktop')
    .append(fragment('<div>Lowest price in the last 365 days: $24.99</div>'));
  await wait(300);
  assert.equal(body().hidden, true);
  toggle().click();
  assert.equal(body().hidden, false);
  assert.match(body().textContent, /1-year low: \$24\.99/);
  assert.match(body().textContent, /median price/);
});

test('the card follows when only the kind of reference price changes', async () => {
  const label = globalThis.document.querySelector('.basisPrice');
  label.firstChild.replaceWith('List Price: ');
  await wait(300);
  assert.match(toggle().textContent, /vs List/);
  assert.equal(body().hidden, false);
  assert.match(body().textContent, /suggested price/);
});

const history = () => globalThis.document.querySelector('#apex_desktop > div:last-child');

test('while open, the card follows the 1-year low, and focus is kept without scrolling', async () => {
  // Another color was picked: the new price comes first, its price history later.
  globalThis.document.querySelector('.priceToPay .a-offscreen').textContent = '$20.00';
  await wait(300);
  assert.match(body().textContent, /Price now\$20\.00/);
  history().after(fragment('<div><a href="#h">See price history</a></div>'));
  await wait(300);
  const link = body().querySelector('.ds-link');
  assert.equal(link.textContent, "Show Amazon's price history");
  link.focus();
  let options;
  toggle().focus = function (o) {
    options = o;
    globalThis.HTMLElement.prototype.focus.call(this, o);
  };
  const button = toggle();
  history().previousElementSibling.textContent = 'Lowest price in the last 365 days: $18.00';
  await wait(300);
  assert.match(body().textContent, /1-year low: \$18\.00\. The price now is 11% above it/);
  assert.equal(toggle() === button, true);
  assert.equal(globalThis.document.activeElement === button, true);
  assert.deepEqual(options, { preventScroll: true });
});

test('while closed, the page is not read for the 1-year low', async () => {
  toggle().click();
  assert.equal(body().hidden, true);
  const read = DS.history.parseYearLow;
  let reads = 0;
  DS.history.parseYearLow = (...args) => {
    reads += 1;
    return read(...args);
  };
  history().previousElementSibling.textContent = 'Lowest price in the last 365 days: $16.00';
  await wait(300);
  assert.equal(reads, 0);
  toggle().click();
  assert.equal(reads, 1);
  assert.match(body().textContent, /1-year low: \$16\.00/);
});

test('a change that does not concern the price leaves the card alone', async () => {
  const card = globalThis.document.querySelector('.ds-card');
  const line = body().querySelector('.ds-yearlow');
  globalThis.document.querySelector('#feature-bullets').append(fragment('<p>More text</p>'));
  await wait(300);
  assert.equal(globalThis.document.querySelector('.ds-card') === card, true);
  assert.equal(body().querySelector('.ds-yearlow') === line, true);
});

test('an open card follows a price and a 1-year low that change in their own text', async () => {
  assert.equal(body().hidden, false);
  globalThis.document.querySelector('.priceToPay .a-offscreen').firstChild.nodeValue = '$25.00';
  history().previousElementSibling.firstChild.nodeValue =
    'Lowest price in the last 365 days: $20.00';
  await wait(300);
  assert.match(body().textContent, /Price now\$25\.00.*1-year low: \$20\.00/);
});

test("Amazon's history button drawn again: focus stays on ours, and ours uses the new one", async () => {
  const ours = () => body().querySelector('.ds-link');
  ours().focus();
  const button = fragment('<button>See price history</button>');
  let used = 0;
  button.scrollIntoView = () => {};
  button.addEventListener('click', () => (used += 1));
  history().replaceWith(button);
  await wait(300);
  assert.equal(globalThis.document.activeElement === ours(), true);
  ours().click();
  assert.equal(used, 1);
});

test('after an update of the add-on, one card is left, and it works', async () => {
  const { outerHTML } = globalThis.document.documentElement;
  assert.match(outerHTML, /ds-card/);
  // The page stays as it is, but what the old copy listened to is dead.
  setupDom(outerHTML, 'https://www.amazon.com/dp/B0TEST0002');
  const fresh = loadLib();
  fresh.product.start(fresh.stores.STORES['www.amazon.com']);
  await wait(300);
  assert.equal(globalThis.document.querySelectorAll('.ds-card').length, 1);
  toggle().click();
  assert.equal(body().hidden, false);
  assert.match(body().textContent, /Price now/);
});
