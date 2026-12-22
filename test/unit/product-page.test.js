'use strict';

// The "Explain this price" card on a made-up product page that changes after it has loaded.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

setupDom(
  m.productPage({ price: 30, ref: { label: 'Typical price:', amount: 40 } }),
  'https://www.amazon.com/dp/B0TEST0002',
);
const DS = loadLib();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
