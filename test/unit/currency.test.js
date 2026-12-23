'use strict';

// Prices in another currency than the store's own, as Amazon shows them to shoppers abroad.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

const M = '−';
const N = '\u00a0';
const { eur, eurCode, eurAfter, eurSpaced, vnd, yen, kwd } = m.ABROAD;

setupDom();
let DS = loadLib();
const wait = stopClock();
const { STORES } = DS.stores;
const US = STORES['www.amazon.com'];
const CA = STORES['www.amazon.ca'];
const UK = STORES['www.amazon.co.uk'];
const AU = STORES['www.amazon.com.au'];

const card = (opts) => fragment(m.searchCard({ asin: 'B000TEST01', ...opts }));
const read = (opts, store = US) => DS.card.readSearchCard(card(opts), store);
const badges = (d, store = US) =>
  DS.badge.badgeItems(d, DS.settings.DEFAULTS, store).map((i) => i.text);
const popup = (d, opts, store = US) =>
  DS.el('div', null, DS.badge.explanation(d, store, opts)).textContent;
/** Reads a price and writes it, and another amount, the same way. */
const both = (text, other, store = US) => {
  const { amount, currency } = DS.money.read(text, store);
  return [amount, DS.money.write(amount, store, currency), DS.money.write(other, store, currency)];
};

test('an amount is written the way the page writes the price', () => {
  assert.deepEqual(both('€27.50', 1200), [27.5, '€27.50', '€1,200.00']);
  assert.deepEqual(both('EUR 27.50', 5), [27.5, 'EUR 27.50', 'EUR 5.00']);
  assert.deepEqual(both(`ILS${N}104.90`, 5), [104.9, `ILS${N}104.90`, `ILS${N}5.00`]);
  assert.deepEqual(both('CA$39.99', 5), [39.99, 'CA$39.99', 'CA$5.00']);
  assert.deepEqual(both('¥4,500', 1500), [4500, '¥4,500', '¥1,500']);
  assert.deepEqual(both('VND 919,222', 1000), [919222, 'VND 919,222', 'VND 1,000']);
  assert.deepEqual(both('₹2,499.00', 5), [2499, '₹2,499.00', '₹5.00']);
  assert.deepEqual(both('₹1,02,499.00', 250000), [102499, '₹1,02,499.00', '₹2,50,000.00']);
});

test('spaces, commas and a mark after the number are kept', () => {
  assert.deepEqual(both('1.299,99 €', 2000), [1299.99, '1.299,99 €', '2.000,00 €']);
  assert.deepEqual(both(`1${N}299,99${N}€`, 5), [1299.99, `1${N}299,99${N}€`, `5,00${N}€`]);
  assert.deepEqual(both('919 222 VND', 1000), [919222, '919 222 VND', '1 000 VND']);
  assert.deepEqual(both('EUR 1 299,99', 5), [1299.99, 'EUR 1 299,99', 'EUR 5,00']);
  assert.deepEqual(both("CHF 1'299.00", 5), [1299, "CHF 1'299.00", 'CHF 5.00']);
});

test('three decimals are read only for a currency that has them', () => {
  assert.deepEqual(both('KWD 8.251', 1.5), [8.251, 'KWD 8.251', 'KWD 1.500']);
  assert.deepEqual(both('8,251 KWD', 1.5), [8.251, '8,251 KWD', '1,500 KWD']);
  assert.deepEqual(both('KWD 1,250.500', 5), [1250.5, 'KWD 1,250.500', 'KWD 5.000']);
  assert.deepEqual(both('VND 8.251', 5000), [8251, 'VND 8.251', 'VND 5.000']);
});

test("the store's own currency is recognized with a longer mark", () => {
  const own = (text, store) => assert.equal(DS.money.read(text, store).currency, null, text);
  for (const text of ['$5.00', 'US$5.00', 'USD 5.00', '24.99', 'NOW $5.00']) own(text, US);
  for (const text of ['$5', 'CDN$ 5', 'CA$5', `1${N}299,99${N}$`, '5,00 $ CA']) own(text, CA);
  for (const text of ['$5', 'A$5', 'AU$5']) own(text, AU);
  for (const text of ['£5', 'GBP 5']) own(text, UK);
  const mark = (text, store) => DS.money.read(text, store).currency.mark;
  assert.equal(mark('US$5.00', CA), 'US$');
  assert.equal(mark('5,00 $ US', CA), '$ US');
  assert.equal(mark('$5.00', UK), '$');
  assert.equal(mark('£5.00', US), '£');
});

test('the parser stays strict, and words are never a currency mark', () => {
  assert.equal(DS.money.read('$5 100 count', US).amount, 5);
  assert.equal(DS.money.read('€5 100 count', US).amount, 5);
  assert.equal(DS.money.read('EUR 5 100 count', US).amount, 5);
  for (const text of ['Pack of 2', '4.5 out of 5', '100 g', 'SET 3', '2 PCS']) {
    const found = DS.money.read(text, US);
    assert.equal((found && found.currency && found.currency.mark) || '', '', text);
  }
  // A mark that is not known is left out rather than replaced by the store's.
  assert.deepEqual(both('27,50 zł', 5), [27.5, '27,50', '5,00']);
});

test('a search card in euros: reference, savings and the badge', () => {
  const d = read({ currency: eur, price: 27.5, ref: { label: 'Typical:', amount: 41.25 } });
  assert.deepEqual([d.price, d.ref.amount, d.pct, d.saved], [27.5, 41.25, 33, 13.75]);
  assert.deepEqual(badges(d), [`${M}33% vs Typical`]);
  assert.match(popup(d), /Typical price€41\.25Price now€27\.50You save€13\.75 \(33%\)/);
  assert.doesNotMatch(popup(d), /\$/);
});

test('every way to write a price is followed on a card', () => {
  const save = (currency, price, amount) =>
    popup(read({ currency, price, ref: { label: 'Was:', amount } })).match(/You save(.*) \(/)[1];
  assert.equal(save(eurCode, 27.5, 41.25), `EUR${N}13.75`);
  assert.equal(save(eurAfter, 1027.5, 2541.25), `1.513,75${N}€`);
  assert.equal(save(eurSpaced, 1027.5, 2541.25), `1${N}513,75${N}€`);
  assert.equal(save(vnd, 919222, 1225629), `VND${N}306,407`);
  assert.equal(save(yen, 4500, 6000), '¥1,500');
  assert.equal(save(kwd, 8.251, 12.502), `KWD${N}4.251`);
});

test('the visual half of a split price is read with its currency', () => {
  const split = (currency, price) => {
    const el = fragment(`<span class="a-price">${m.splitPrice(price, currency)}</span>`);
    const found = DS.money.readPrice(el, US);
    return [found.amount, DS.money.write(found.amount, US, found.currency)];
  };
  assert.deepEqual(split(eur, 1027.5), [1027.5, '€1,027.50']);
  assert.deepEqual(split(eurAfter, 1027.5), [1027.5, `1.027,50${N}€`]);
  assert.deepEqual(split(vnd, 919222), [919222, `VND${N}919,222`]);
  assert.deepEqual(split(kwd, 8.251), [8.251, `KWD${N}8.251`]);
  // A number that cannot be read for certain gives no price, never one in dollars.
  const unknown = { mark: 'zł', gap: ' ', after: true, group: ' ', digits: 0 };
  const el = fragment(`<span class="a-price">${m.splitPrice(1299, unknown)}</span>`);
  assert.equal(DS.money.readPrice(el, US), null);
});

test('a coupon by amount, in each way to write it', () => {
  const coupon = (currency, price, off) =>
    read({ currency, price, coupon: m.coupons.saveOld(m.money(off, currency)) });
  const euros = coupon(eur, 27.5, 5);
  assert.equal(euros.couponPrice, 22.5);
  assert.deepEqual(badges(euros), ['No reference price', `Coupon ${M}€5.00`]);
  assert.match(popup(euros), /Coupon \(€5\.00 off\): €27\.50 − €5\.00 = €22\.50, 18% below/);
  assert.equal(coupon(eurAfter, 1300, 1100).couponPrice, 200);
  assert.equal(coupon(eurSpaced, 1300, 1100).couponPrice, 200);
  assert.equal(coupon(vnd, 919222, 50000).couponPrice, 869222);
  assert.equal(coupon(kwd, 8.251, 1.125).couponPrice, 7.126);
  const pay = read({ currency: eur, price: 27.5, coupon: m.coupons.youPay('€24.00') });
  assert.deepEqual(badges(pay), ['No reference price', '€24.00 with coupon']);
  // Without its decimals, the coupon is still written like the price.
  const whole = read({ currency: eur, price: 27.5, coupon: m.coupons.saveOld('€5') });
  assert.deepEqual(badges(whole), ['No reference price', `Coupon ${M}€5.00`]);
  // A coupon that needs decimals the price does not show keeps them.
  const cents = read({ currency: yen, price: 27, coupon: m.coupons.saveOld('¥5.50') });
  assert.match(popup(cents), /¥27 − ¥5\.50 = ¥21\.50/);
});

test('a coupon by percent rounds to the smallest amount the currency shows', () => {
  const after = (currency, price, pct) =>
    read({ currency, price, coupon: m.coupons.applied(pct) }).couponPrice;
  assert.equal(after(eur, 3.75, '16.4%'), 3.14);
  assert.equal(after(yen, 4505, '5%'), 4280);
  assert.equal(after(yen, 4510, '5%'), 4285);
  assert.equal(after(vnd, 919222, '16.4%'), 768470);
  assert.equal(after(kwd, 8.251, '10%'), 7.426);
  assert.equal(after(kwd, 0.75, '16.4%'), 0.627);
  assert.equal(after(kwd, 8.25, '5%'), 7.838);
});

test('two currencies are never compared', () => {
  const ref = read({
    currency: eur,
    refCurrency: '$',
    price: 27.5,
    ref: { label: 'Typical:', amount: 41.25 },
  });
  assert.equal(ref.ref, null);
  assert.deepEqual(badges(ref), ['No reference price']);
  const own = read({ refCurrency: eur, price: 27.5, ref: { label: 'Typical:', amount: 41.25 } });
  assert.equal(own.ref, null);
  const coupon = (currency, text) =>
    read({ currency, price: 27.5, coupon: m.coupons.saveOld(text) }).coupon;
  assert.equal(coupon(eur, '$5.00'), null);
  assert.equal(coupon('$', '€5.00'), null);
  assert.equal(coupon('$', 'HK$5.00'), null);
  assert.equal(coupon({ mark: 'A$' }, 'CA$5.00'), null);
  assert.equal(coupon({ mark: 'A$' }, 'A$5.00').value, 5);
  const text = (now, was) =>
    DS.card.readSearchCard(
      fragment(
        `<div data-asin="B000TEST01"><h2>x</h2>${m.mainPrice(27.5, now)}<p>Was: ${m.money(41.25, was)}</p></div>`,
      ),
      US,
    ).ref;
  assert.equal(text(eur, eur).amount, 41.25);
  assert.equal(text(eurAfter, eurAfter).amount, 41.25);
  assert.equal(text(eur, '$'), null);
  assert.equal(text('$', eur), null);
});

test('a badge is built again when only the currency changes', () => {
  const key = (currency) => DS.badge.factsKey(read({ currency, price: 27.5 }));
  assert.notEqual(key(eur), key('$'));
  assert.notEqual(key(eur), key(eurCode));
  assert.equal(key(eur), key(eur));
});

test('a wishlist item in euros: the drop since it was added', () => {
  const item = (currency, was, price = 30) =>
    DS.card.readWishlistItem(
      fragment(
        m
          .wishlistItem({ id: 'I1', asin: 'B0WISH0001', title: 'x', price, currency })
          .replace('</h2>', `</h2><p>Price dropped 40% (was ${was} when added to List)</p>`),
      ),
      US,
    ).drop;
  assert.deepEqual(item(eur, '€50.00'), { was: 50, pct: 40, saved: 20 });
  assert.deepEqual(item(eurAfter, `50,00${N}€`), { was: 50, pct: 40, saved: 20 });
  assert.deepEqual(item(kwd, `KWD${N}50.125`), { was: 50.125, pct: 40, saved: 20.125 });
  assert.equal(item(eur, '$50.00'), null);
  assert.equal(item('$', '€50.00'), null);
});

test('the 1-year low counts only in the currency of the price', () => {
  const doc = (html) => new globalThis.DOMParser().parseFromString(html, 'text/html');
  const low = (html, sym) =>
    DS.history.parseYearLow(doc(html), US, DS.money.read(m.money(30, sym), US).currency);
  const page = (currency, yearLow) => m.productPage({ price: 30, currency, yearLow });
  assert.equal(low(page(eur, 24.99), eur), 24.99);
  assert.equal(low(page(eurAfter, 1024.99), eurAfter), 1024.99);
  assert.equal(low(page(vnd, 750000), vnd), 750000);
  assert.equal(low(page(kwd, 7.125), kwd), 7.125);
  // Thousands split by a space are read in full, or not at all when the price has none.
  const spaced = { ...vnd, group: ' ' };
  const lowFor = (price, amount) =>
    DS.history.parseYearLow(
      doc(m.productPage({ price, currency: spaced, yearLow: amount })),
      US,
      DS.money.read(m.money(price, spaced), US).currency,
    );
  assert.equal(lowFor(919222, 750000), 750000);
  assert.equal(lowFor(950, 1750), null);
  assert.equal(lowFor(950, 750), 750);
  assert.equal(low(page('$', 24.99), eur), null);
  assert.equal(low(page(eur, 24.99), '$'), null);
  // The price right before the words is not the low.
  const words = 'lowest price in the last 365 days';
  assert.equal(low(`<p>€30.00</p><p>${words}: $24.99</p>`, eur), null);
  assert.equal(low(`<p>€24.99 is the ${words}</p>`, eur), 24.99);
  // The page's data does not say which currency its amounts are in.
  const data = '<script type="a-state">{"lowestPrice365": 17.5}</script>';
  assert.equal(low(data, '$'), 17.5);
  assert.equal(low(data, eur), null);
});

test('the 1-year low is loaded again for another currency', async () => {
  const text = m.productPage({ price: 30, currency: eur, yearLow: 24.99 });
  DS.env.fetchSameOrigin = async (url) => ({ ok: true, url, text });
  const { currency } = DS.money.read('€30.00', US);
  const url = 'https://www.amazon.com/dp/B0TESTLOW1';
  assert.deepEqual(await DS.history.loadYearLow(url, US, null), { status: 'none' });
  assert.deepEqual(await DS.history.loadYearLow(url, US, currency), {
    status: 'found',
    amount: 24.99,
  });
});

test('amounts in the rarer currency come last, and do not pass an amount filter', () => {
  const data = (currency, price, amount) =>
    read({ currency, price, ref: { label: 'Typical:', amount } });
  const items = [
    data(eur, 10, 90),
    data('$', 30, 40),
    data(yen, 5, 5000),
    data('$', 20, 50),
    { readable: false },
  ].map((d, index) => ({ data: d, index }));
  const ids = (order) => DS.order.sortItems(items, order).map((i) => i.index);
  assert.deepEqual(ids('saved'), [3, 1, 0, 2, 4]);
  assert.deepEqual(ids('price'), [3, 1, 0, 2, 4]);
  // Percentages can be compared whatever the currency.
  assert.deepEqual(ids('pct'), [2, 0, 3, 1, 4]);
  const s = { ...DS.settings.DEFAULTS, minSaved: 5 };
  assert.equal(DS.order.summarize(items, s).filtered, 3);
  assert.equal(DS.order.verdict(items[0].data, s, null), 'filtered');
  assert.equal(DS.order.verdict(items[1].data, s, null), null);
  const wish = (id, currency, price, was) => ({
    index: id,
    data: {
      readable: true,
      currency: DS.money.read(m.money(price, currency), US).currency,
      drop: { pct: 10, saved: was - price },
    },
  });
  const list = [wish(0, yen, 100, 900), wish(1, '$', 10, 20), wish(2, '$', 10, 30)];
  const order = (key) => DS.wishlist.sortItems(list, key).map((i) => i.index);
  assert.deepEqual(order('dropSaved'), [2, 1, 0]);
});

const $ = (selector) => globalThis.document.querySelector(selector);

test('search page: labels, pop-up and badge follow the currency of the results', async () => {
  const ref = { label: 'Typical:', amount: 60 };
  const cards = [1, 2, 3].map((n) =>
    m.searchCard({ asin: `B0TEST000${n}`, price: 50, ref, currency: n < 3 ? eur : '$' }),
  );
  setupDom(m.searchPage({ cards }), 'https://www.amazon.com/s?k=desk+lamp');
  DS = loadLib();
  DS.search.start(US);
  assert.equal($('option[value="saved"]').textContent, '€ saved');
  assert.match($('.ds-more').textContent, /Saved at least €/);
  $('[data-asin="B0TEST0001"] .ds-badge').click();
  assert.match($('.ds-pop').textContent, /You save€10\.00/);
  DS.popover.close(false);
  // Amazon draws the prices again in dollars, with the same numbers.
  for (const n of globalThis.document.querySelectorAll('.a-price .a-offscreen')) {
    n.textContent = n.textContent.replace('€', '$');
  }
  await wait(300);
  assert.equal($('option[value="saved"]').textContent, '$ saved');
  assert.match($('.ds-more').textContent, /Saved at least \$/);
  $('[data-asin="B0TEST0001"] .ds-badge').click();
  assert.match($('.ds-pop').textContent, /You save\$10\.00/);
});

test('product page: the card writes every amount like the price', () => {
  setupDom(
    m.productPage({
      currency: eurAfter,
      price: 1027.5,
      ref: { label: 'Typical price:', amount: 1541.25 },
      coupon: m.coupons.applied('10%'),
      yearLow: 1000,
    }),
    'https://www.amazon.com/dp/B0TEST0002',
  );
  DS = loadLib();
  DS.product.start(US);
  $('.ds-card-toggle').click();
  const text = $('.ds-card-body').textContent.replaceAll(N, ' ');
  assert.match(text, /Typical price1\.541,25 €Price now1\.027,50 €You save513,75 € \(33%\)/);
  assert.match(text, /1\.027,50 € − 102,75 € = 924,75 €, 40% below/);
  assert.match(text, /1-year low: 1\.000,00 €\. The price now is 3% above it/);
  assert.doesNotMatch(text, /\$/);
});

test('wishlist page: the label and the pop-up name the currency of the list', () => {
  const items = [
    m.wishlistItem({
      id: 'I1',
      asin: 'B0WISH0001',
      title: 'One',
      price: 30,
      drop: { pct: 40, was: 50 },
      currency: eur,
    }),
  ];
  setupDom(m.wishlistPage({ items }), 'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST');
  DS = loadLib();
  DS.wishlist.start(US);
  assert.equal($('option[value="dropSaved"]').textContent, '€ dropped since added');
  $('.ds-badge').click();
  assert.match(
    $('.ds-pop').textContent,
    /it cost €50\.00\. It costs €30\.00 now: €20\.00 less \(40%\)/,
  );
});
