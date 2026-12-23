'use strict';

// Reads the real, scrubbed amazon.com pages in test/fixtures/real under their own addresses.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setupDom, loadLib } = require('../support/dom.js');

const realDir = path.join(__dirname, '..', 'fixtures', 'real');

/** Loads one capture as the current page and returns the content script namespace. */
function open(file, url) {
  setupDom(fs.readFileSync(path.join(realDir, file), 'utf8'), url);
  const DS = loadLib();
  return { DS, US: DS.stores.STORES['www.amazon.com'] };
}

/** Every result card on the page, read, by ASIN. */
function cardsOf(file, url) {
  const { DS, US } = open(file, url);
  const out = {};
  for (const card of globalThis.document.querySelectorAll(DS.card.CARD_SEL)) {
    const d = DS.card.readSearchCard(card, US);
    out[d.asin] = d;
  }
  return { DS, US, cards: out };
}

function refOf(d) {
  return d.ref ? [d.ref.kind, d.ref.amount] : null;
}

test('real search page, cables: prices, references, coupons and promotions', () => {
  const { DS, cards } = cardsOf('search-us-cables.html', 'https://www.amazon.com/s?k=usb+c+cable');
  assert.deepEqual(Object.keys(cards).sort(), [
    'B088NRLMPV',
    'B08FYNN55Z',
    'B09N94MZG9',
    'B0CFQ5T5F6',
    'B0CG1LGWR6',
    'B0D427SD53',
    'B0DSDXHCNC',
  ]);

  const sponsored = Object.values(cards).filter((d) => d.sponsored);
  assert.deepEqual(
    sponsored.map((d) => d.asin),
    ['B0DSDXHCNC'],
  );

  // Coupons: the visible "You pay" line counts, the hidden "% off coupon applied" copy does not.
  const teeind = cards.B08FYNN55Z;
  assert.equal(teeind.price, 9.99);
  assert.equal(teeind.ref, null);
  assert.equal(teeind.coupon.kind, 'final');
  assert.equal(teeind.couponPrice, 8.99);
  const fivePack = cards.B0D427SD53;
  assert.equal(fivePack.price, 9.99);
  assert.equal(fivePack.coupon.kind, 'final');
  assert.equal(fivePack.couponPrice, 9.49);

  const ugreen = cards.B09N94MZG9;
  assert.equal(ugreen.price, 8.99);
  assert.deepEqual(refOf(ugreen), ['list', 12.99]);
  assert.equal(ugreen.pct, 31);
  assert.equal(ugreen.deal, 'Limited time deal');

  // "Save 10% at checkout" and "Save 5% on 3 select item(s)" are promotions, not coupons.
  assert.equal(cards.B0CFQ5T5F6.price, 12.99);
  assert.equal(cards.B0CFQ5T5F6.coupon, null);
  assert.equal(cards.B0CFQ5T5F6.couponPrice, null);
  const lisen = cards.B0CG1LGWR6;
  assert.equal(lisen.price, 8.99);
  assert.deepEqual(refOf(lisen), ['list', 9.99]);
  assert.equal(lisen.coupon, null);

  assert.equal(cards.B088NRLMPV.price, 9.99);
  assert.equal(cards.B088NRLMPV.ref, null);
  assert.equal(cards.B0DSDXHCNC.price, 14.49);
  assert.equal(cards.B0DSDXHCNC.ref, null);

  // "Join Prime to get FREE delivery" is on every card and is about delivery, not the price.
  for (const d of Object.values(cards)) {
    assert.equal(d.primeOnly, false, d.asin);
    assert.equal(d.inCart, false, d.asin);
  }

  const next = DS.scan.nextAfter(globalThis.document, globalThis.location.href, 1, true);
  assert.equal(next.page, 2);
  assert.equal(next.url, 'https://www.amazon.com/s?k=usb+c+cable&page=2');
});

test('real search page, earbuds: Typical, Exclusive Prime price and Click to see price', () => {
  const { DS, US, cards } = cardsOf('search-us-earbuds.html', 'https://www.amazon.com/s?k=earbuds');
  assert.equal(Object.keys(cards).length, 7);

  const overall = cards.B0HPKHYNHK;
  assert.equal(overall.price, 19.98);
  assert.deepEqual(refOf(overall), ['typical', 249.99]);
  assert.equal(overall.primeOnly, true);
  assert.equal(overall.sponsored, false);

  const tozo = cards.B0DD41G2NZ;
  assert.equal(tozo.price, 27.99);
  assert.deepEqual(refOf(tozo), ['list', 39.99]);
  assert.equal(tozo.pct, 30);
  assert.equal(tozo.primeOnly, true);
  assert.equal(tozo.sponsored, true);

  // The unit price "($19.98/count)" is not a reference price.
  const jbl = cards.B0C1QNRGHC;
  assert.equal(jbl.price, 39.95);
  assert.deepEqual(refOf(jbl), ['typical', 49.95]);
  assert.equal(jbl.deal, 'Limited time deal');
  assert.equal(jbl.primeOnly, false);

  const airpods = cards.B0FQFB8FMG;
  assert.equal(airpods.price, 199);
  assert.deepEqual(refOf(airpods), ['list', 249]);
  assert.equal(airpods.pct, 20);

  const tagry = cards.B09LD1T57H;
  assert.equal(tagry.price, 35.99);
  assert.equal(tagry.ref, null);
  assert.equal(tagry.primeOnly, false);

  for (const asin of ['B0D8BZDPXB', 'B0DN45YMP6']) {
    const d = cards[asin];
    assert.equal(d.price, null, asin);
    assert.equal(d.inCart, true, asin);
    assert.equal(d.readable, false, asin);
    assert.equal(d.primeOnly, false, asin);
    assert.deepEqual(DS.badge.badgeItems(d, { compact: false }, US), [], asin);
  }

  for (const d of Object.values(cards)) assert.equal(d.coupon, null, d.asin);
});

const PRODUCTS = [
  {
    file: 'product-us-ltd.html',
    asin: 'B095T14D4S',
    price: 59.99,
    ref: ['list', 79.99],
    pct: 25,
    deal: 'Limited time deal',
  },
  {
    file: 'product-us-typical.html',
    asin: 'B0C1QNRGHC',
    price: 39.95,
    ref: ['typical', 49.95],
    pct: 20,
    deal: 'Limited time deal',
  },
  {
    file: 'product-us-primeexcl.html',
    asin: 'B0HPKHYNHK',
    price: 19.98,
    ref: ['typical', 249.99],
    pct: 92,
    primeOnly: true,
  },
  {
    file: 'product-us-coupon.html',
    asin: 'B08FYNN55Z',
    price: 9.99,
    ref: null,
    pct: 0,
    coupon: { kind: 'pct', value: 10 },
    couponPrice: 8.99,
  },
  { file: 'product-us-echo.html', asin: 'B09B8V1LZ3', price: 79.99, ref: null, pct: 0 },
];

for (const p of PRODUCTS) {
  test(`real product page ${p.file}: price, reference, coupon and Prime-only`, () => {
    const { DS, US } = open(p.file, `https://www.amazon.com/dp/${p.asin}`);
    const d = DS.card.readProduct(globalThis.document, US);
    assert.ok(d, 'the price block is read');
    assert.equal(d.asin, p.asin);
    assert.equal(d.price, p.price);
    assert.deepEqual(refOf(d), p.ref);
    assert.equal(d.pct, p.pct);
    assert.equal(d.primeOnly, !!p.primeOnly);
    assert.equal(d.deal, p.deal || null);
    if (p.coupon) {
      assert.equal(d.coupon.kind, p.coupon.kind);
      assert.equal(d.coupon.value, p.coupon.value);
      assert.equal(d.couponPrice, p.couponPrice);
    } else {
      // "Save 20% with Trade-In" and "Up to 15% off if you qualify" are not coupons.
      assert.equal(d.coupon, null);
    }
  });
}

test('real product page: the blank screen reader price falls back to the split parts', () => {
  const { DS, US } = open('product-us-coupon.html', 'https://www.amazon.com/dp/B08FYNN55Z');
  const pay = globalThis.document.querySelector(
    '#corePriceDisplay_desktop_feature_div .priceToPay',
  );
  assert.equal(pay.querySelector('.a-offscreen').textContent.trim(), '');
  assert.equal(DS.money.readPrice(pay, US).amount, 9.99);
});

test('real bot wall counts as a captcha for the scan and the 1-year low', async () => {
  const { DS, US } = open('bot-wall.html', 'https://www.amazon.com/s?k=earbuds&page=2');
  assert.equal(DS.history.blockedReason(globalThis.document, globalThis.location.href), 'captcha');
  const html = fs.readFileSync(path.join(realDir, 'bot-wall.html'), 'utf8');
  DS.env.fetchSameOrigin = async (url) => ({ ok: true, url, text: html });
  const result = await DS.history.loadYearLow('https://www.amazon.com/dp/B0HPKHYNHK', US);
  assert.deepEqual(result, { status: 'blocked' });
});

test('an error page with no product is not read as "no 1-year low"', async () => {
  const { DS, US } = open('search-us-cables.html', 'https://www.amazon.com/s?k=usb+c+cable');
  const html =
    '<!doctype html><html><body><p>We&#39;re sorry. An error occurred when we tried to process your request.</p></body></html>';
  DS.env.fetchSameOrigin = async (url) => ({ ok: true, url, text: html });
  const result = await DS.history.loadYearLow('https://www.amazon.com/dp/B0ERROR001', US);
  assert.deepEqual(result, { status: 'error' });
});
