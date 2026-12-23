'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

setupDom('<!doctype html><html><body></body></html>', 'https://www.amazon.com/dp/B0TEST0002');
const DS = loadLib();
const US = DS.stores.STORES['www.amazon.com'];

const doc = (html) => new JSDOM(html).window.document;

test('reads the product page price block', () => {
  const d = DS.card.readProduct(
    doc(
      m.productPage({
        price: 29.99,
        ref: { label: 'Typical price:', amount: 44.99 },
        coupon: m.coupons.applied('10%'),
        low30: true,
        primeOnly: true,
        deal: 'Limited time deal',
      }),
    ),
    US,
  );
  assert.equal(d.price, 29.99);
  assert.equal(d.ref.kind, 'typical');
  assert.equal(d.pct, 33);
  assert.equal(d.couponPrice, 26.99);
  assert.equal(d.low30, true);
  assert.equal(d.primeOnly, true);
  assert.equal(d.deal, 'Limited time deal');
});

test('a product page without a price gives null', () => {
  assert.equal(
    DS.card.readProduct(doc('<html><body><div id="title">x</div></body></html>'), US),
    null,
  );
});

test('reads the 1-year low from text and from page data', () => {
  assert.equal(
    DS.history.parseYearLow(doc(m.productPage({ price: 30, yearLow: 24.99 })), US),
    24.99,
  );
  assert.equal(DS.history.parseYearLow(doc('<body><p>1-year low: $12.00</p></body>'), US), 12);
  const data =
    '<body><script type="a-state" data-a-state=\'{"key":"ph"}\'>{"priceHistory":{"year":{"lowestPrice":{"amount":17.5}}}}</script></body>';
  assert.equal(DS.history.parseYearLow(doc(data), US), 17.5);
  assert.equal(DS.history.parseYearLow(doc(m.productPage({ price: 30 })), US), null);
});

test('page data: only lowest or minimum price keys count, at word boundaries', () => {
  const find = (data) => DS.history.findInData(data, false, US);
  assert.equal(find({ lowestPrice365: 12.5 }), 12.5);
  assert.equal(find({ lowest_price_12_months: '$9.99' }), 9.99);
  assert.equal(find({ year: { minPrice: { amount: 8 } } }), 8);
  assert.equal(find({ year: { minQuantity: 3 } }), null);
  assert.equal(find({ year: { admin: 4 } }), null);
  assert.equal(find({ year: { minQuantity: 3, lowestPrice: { amount: 17.5 } } }), 17.5);
  assert.equal(find({ lastYear: { minOrderSize: 2 } }), null);
  assert.equal(find({ year: { min: 1700000000 } }), null);
  assert.equal(find({ year: { min: 1.2345 } }), null);
});

test('recognizes captcha and sign-in pages', () => {
  assert.equal(
    DS.history.blockedReason(doc(m.captchaPage()), 'https://www.amazon.com/s?k=x'),
    'captcha',
  );
  assert.equal(DS.history.blockedReason(doc('<form name="signIn"></form>'), ''), 'signin');
  assert.equal(
    DS.history.blockedReason(doc('<p>ok</p>'), 'https://www.amazon.com/ap/signin?x=1'),
    'signin',
  );
  assert.equal(
    DS.history.blockedReason(doc(m.searchPage({ cards: [] })), 'https://www.amazon.com/s'),
    null,
  );
});

test('reads wishlist items and the drop since added', () => {
  const li = fragment(
    m.wishlistItem({
      id: 'I1',
      asin: 'B0WISH0001',
      title: 'x',
      price: 30,
      drop: { pct: 40, was: 50 },
    }),
  );
  const d = DS.card.readWishlistItem(li, US);
  assert.equal(d.asin, 'B0WISH0001');
  assert.equal(d.price, 30);
  assert.deepEqual(d.drop, { was: 50, pct: 40, saved: 20 });
  const plain = DS.card.readWishlistItem(
    fragment(m.wishlistItem({ id: 'I2', asin: 'B0WISH0002', title: 'y', price: null })),
    US,
  );
  assert.equal(plain.readable, false);
  assert.equal(plain.drop, null);
});

test('parseDrop reads Amazon wishlist wording', () => {
  assert.deepEqual(DS.card.parseDrop('Price dropped 41% (was $50.00 when added to List)', US), {
    pct: 41,
    was: 50,
  });
  assert.equal(DS.card.parseDrop('Price dropped', US), null);
});

test('scan finds the next page from the Next link or by number', () => {
  const page1 = doc(m.searchPage({ cards: [], page: 1 }));
  const next = DS.scan.nextAfter(page1, 'https://www.amazon.com/s?k=desk+lamp', 1, true);
  assert.equal(next.page, 2);
  const last = doc(m.searchPage({ cards: [], page: 5, lastPage: 5 }));
  assert.equal(DS.scan.nextAfter(last, 'https://www.amazon.com/s?k=x&page=5', 5, true), null);
  const auto = doc(m.searchPage({ cards: [], autoLoad: true }));
  const byNumber = DS.scan.nextAfter(auto, 'https://www.amazon.com/s?k=x', 1, true);
  assert.equal(byNumber.url, 'https://www.amazon.com/s?k=x&page=2');
});

test('a search for the word "captcha" is not taken for a captcha page', () => {
  const page = doc(m.searchPage({ cards: [] }));
  for (const url of [
    'https://www.amazon.com/s?k=captcha+book&page=2',
    'https://www.amazon.com/s?k=a&ref=/ap/signin',
  ]) {
    assert.equal(DS.history.blockedReason(page, url), null, url);
  }
  assert.equal(
    DS.history.blockedReason(doc('<p>x</p>'), 'https://www.amazon.com/errors/validateCaptcha?a=1'),
    'captcha',
  );
});
