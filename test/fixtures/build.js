'use strict';

// Writes the made-up test pages in this folder. Run: node test/fixtures/build.js

const fs = require('node:fs');
const path = require('node:path');
const m = require('../support/markup.js');

const out = (name, html) => fs.writeFileSync(path.join(__dirname, name), html);

function page1Cards(store = 'us') {
  return [
    m.searchCard({
      store,
      asin: 'B0TEST0001',
      index: 1,
      title: 'Plain lamp, no discount',
      price: 24.99,
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0002',
      index: 2,
      title: 'Lamp with typical price',
      price: 29.99,
      ref: { label: 'Typical:', amount: 44.99 },
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0003',
      index: 3,
      title: 'Lamp far below list',
      price: 30,
      ref: { label: 'List:', amount: 100 },
      deal: 'Limited time deal',
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0004',
      index: 4,
      title: 'Sponsored lamp',
      price: 19.99,
      ref: { label: 'List:', amount: 39.99 },
      sponsored: true,
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0005',
      index: 5,
      title: 'Lamp with coupon',
      price: 20,
      ref: { label: 'Typical:', amount: 25 },
      coupon: m.coupons.applied('10%'),
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0006',
      index: 6,
      title: 'Lamp with new coupon wording',
      price: 10.99,
      coupon: m.coupons.youPay('$8.99'),
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0007',
      index: 7,
      title: 'Lamp at 30-day low',
      price: 15,
      ref: { label: 'Was:', amount: 18 },
      low30: true,
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0008',
      index: 8,
      title: 'Prime-only lamp',
      price: 40,
      ref: { label: 'Typical:', amount: 60 },
      prime: '<div class="a-row"><span class="a-color-secondary">Prime Member Price</span></div>',
      coupon: m.coupons.saveOld('$5.00'),
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0009',
      index: 9,
      title: 'Subscribe lamp bulbs',
      price: 18,
      ref: { label: 'One-Time Price:', amount: 20 },
    }),
    m.searchCard({
      store,
      asin: 'B0TEST0010',
      index: 10,
      title: 'Lamp price in cart',
      inCart: true,
    }),
  ];
}

out('search-us.html', m.searchPage({ cards: page1Cards() }));

for (const page of [2, 3, 4, 5]) {
  const cards = [];
  for (let i = 1; i <= 4; i++) {
    const n = page * 100 + i;
    cards.push(
      m.searchCard({
        asin: 'B0TEST' + String(n).padStart(4, '0'),
        index: i,
        title: `Page ${page} lamp ${i}`,
        price: 10 + i,
        ref: { label: 'Typical:', amount: 10 + i + page * 3 },
      }),
    );
  }
  // One card repeats from page 1, as Amazon sometimes does.
  if (page === 2)
    cards.push(m.searchCard({ asin: 'B0TEST0002', index: 5, title: 'Repeat', price: 29.99 }));
  out(`search-us-page${page}.html`, m.searchPage({ page, cards }));
}

out('captcha.html', m.captchaPage());

// A page 2 whose "Next" link has an address that cannot be read: an error in the scan.
out(
  'search-us-bad-link.html',
  m
    .searchPage({ page: 2 })
    .replace(/href="[^"]*"( class="[^"]*s-pagination-next)/, 'href="https://made-up:port/"$1'),
);

out(
  'search-uk.html',
  m.searchPage({
    store: 'uk',
    cards: [
      m.searchCard({
        store: 'uk',
        asin: 'B0TESTUK01',
        index: 1,
        title: 'UK kettle',
        price: 15,
        ref: { label: 'RRP:', amount: 25 },
        coupon: m.coupons.voucher('10%'),
      }),
      m.searchCard({
        store: 'uk',
        asin: 'B0TESTUK02',
        index: 2,
        title: 'UK toaster',
        price: 30,
        ref: { amount: 40 },
      }),
    ],
  }),
);

out(
  'product-us.html',
  m.productPage({
    asin: 'B0TEST0002',
    title: 'Lamp with typical price',
    price: 29.99,
    ref: { label: 'Typical price:', amount: 44.99 },
    yearLow: 24.99,
    coupon: m.coupons.applied('10%'),
    low30: true,
  }),
);
out('product-plain.html', m.productPage({ asin: 'B0TEST0001', title: 'Plain lamp', price: 24.99 }));

out(
  'search-us-autoload.html',
  m.searchPage({ query: 'auto lamp', cards: page1Cards().slice(0, 3), autoLoad: true }),
);

const wl = (n, extra) =>
  m.wishlistItem({
    id: 'I' + String(n).padStart(4, '0') + 'MADEUP',
    asin: 'B0WISH' + String(n).padStart(4, '0'),
    title: `Wished item ${n}`,
    ...extra,
  });
out(
  'wishlist.html',
  m.wishlistPage({
    items: [
      wl(1, { price: 30, drop: { pct: 40, was: 50 } }),
      wl(2, { price: 20 }),
      wl(3, { price: 90, drop: { pct: 10, was: 100 }, ref: { label: 'List:', amount: 120 } }),
      wl(4, { price: 45, ref: { label: 'Typical:', amount: 60 } }),
      wl(5, { price: null }),
    ],
    more: '/hz/wishlist/slv/items?filter=unpurchased&paginationToken=madeup1&itemsLayout=LIST&type=wishlist',
  }),
);
out(
  'wishlist-more-1.html',
  m.wishlistMore({
    items: [wl(6, { price: 10, drop: { pct: 50, was: 20 } }), wl(7, { price: 70 })],
    more: '/hz/wishlist/slv/items?filter=unpurchased&paginationToken=madeup2&itemsLayout=LIST&type=wishlist',
  }),
);
out(
  'wishlist-more-2.html',
  m.wishlistMore({ items: [wl(8, { price: 5, drop: { pct: 75, was: 20 } })] }),
);

// What a shopper abroad can see: the same store, with prices in another currency.
const { vnd } = m.ABROAD;
const abroad = (n, opts) =>
  m.searchCard({ asin: `B0TESTVN0${n}`, index: n, currency: vnd, ...opts });
out(
  'search-us-abroad.html',
  m.searchPage({
    cards: [
      abroad(1, {
        title: 'Lamp in dong',
        price: 919222,
        ref: { label: 'Typical:', amount: 1225629 },
        coupon: m.coupons.saveOld(m.money(50000, vnd)),
      }),
      abroad(2, {
        title: 'Lamp in dong with a % coupon',
        price: 262650,
        ref: { label: 'List:', amount: 525300 },
        coupon: m.coupons.applied('5%'),
      }),
      abroad(3, {
        title: 'Another lamp in dong',
        price: 150000,
        ref: { label: 'Typical:', amount: 200000 },
      }),
    ],
  }),
);
