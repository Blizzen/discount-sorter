'use strict';

// Builders for made-up pages that copy the structure of Amazon's markup. All names, prices and
// IDs are invented.

const SYMBOLS = { us: '$', ca: '$', uk: '£', au: '$' };

/**
 * Ways to write other currencies, as Amazon shows them to shoppers abroad. "VND" was seen on
 * amazon.com; the others are assumed.
 */
const ABROAD = {
  eur: { mark: '€' },
  eurCode: { mark: 'EUR', gap: '\u00a0' },
  eurAfter: { mark: '€', gap: '\u00a0', after: true, group: '.', point: ',' },
  eurSpaced: { mark: '€', gap: '\u00a0', after: true, group: '\u00a0', point: ',' },
  vnd: { mark: 'VND', gap: '\u00a0', digits: 0 },
  yen: { mark: '¥', digits: 0 },
  kwd: { mark: 'KWD', gap: '\u00a0', digits: 3 },
};

/** The parts of an amount. sym: the sign in front of it, or one of ABROAD. */
function parts(amount, sym) {
  const c = typeof sym === 'string' ? { mark: sym } : sym;
  const { mark, gap = '', after = false, group = ',', point = '.', digits = 2 } = c;
  const [whole, frac = ''] = amount.toFixed(digits).split('.');
  return { mark, gap, after, point, frac, whole: whole.replace(/\B(?=(\d{3})+$)/g, group) };
}

function money(amount, sym = '$') {
  const { mark, gap, after, point, frac, whole } = parts(amount, sym);
  const number = whole + (frac && point + frac);
  return after ? number + gap + mark : mark + gap + number;
}

/** The visual half of a price: symbol, whole part and fraction. */
function splitPrice(amount, sym = '$') {
  const { mark, after, point, frac, whole } = parts(amount, sym);
  const symbol = `<span class="a-price-symbol">${mark}</span>`;
  const number =
    `<span class="a-price-whole">${whole}${frac && `<span class="a-price-decimal">${point}</span>`}</span>` +
    (frac && `<span class="a-price-fraction">${frac}</span>`);
  return `<span aria-hidden="true">${after ? number + symbol : symbol + number}</span>`;
}

function mainPrice(amount, sym = '$') {
  return (
    `<span class="a-price" data-a-size="xl" data-a-color="base">` +
    `<span class="a-offscreen">${money(amount, sym)}</span>${splitPrice(amount, sym)}</span>`
  );
}

function textPrice(amount, sym = '$', strike = true) {
  return (
    `<span class="a-price a-text-price" data-a-size="b"${strike ? ' data-a-strike="true"' : ''} data-a-color="secondary">` +
    `<span class="a-offscreen">${money(amount, sym)}</span>` +
    `<span aria-hidden="true">${money(amount, sym)}</span></span>`
  );
}

/**
 * One search result card.
 * opts: asin, title, price, ref: { label, amount, strike }, unit, coupon (HTML), deal, low30,
 * prime (HTML), sponsored, inCart, store, extra (HTML), currency (one of ABROAD), refCurrency
 */
function searchCard(opts) {
  const sym = opts.currency || SYMBOLS[opts.store || 'us'];
  const asin = opts.asin;
  const href = `/Made-Up-Product-${asin}/dp/${asin}/ref=sr_1_1?keywords=test`;
  const priceBlock = [];
  if (opts.inCart) {
    priceBlock.push(
      `<div class="a-row a-size-base a-color-secondary"><span>See price in cart</span></div>`,
    );
  }
  if (opts.price != null) {
    let refHtml = '';
    if (opts.ref) {
      refHtml =
        `<div class="a-section aok-inline-block">` +
        (opts.ref.label
          ? `<span class="a-size-base a-color-secondary">${opts.ref.label} </span>`
          : '') +
        textPrice(opts.ref.amount, opts.refCurrency || sym, opts.ref.strike !== false) +
        `</div>`;
    }
    const unit = opts.unit
      ? `<span class="a-size-base a-color-secondary">(${textPrice(opts.unit, sym, false)}/Count)</span>`
      : '';
    priceBlock.push(
      `<div class="a-row a-size-base a-color-base"><a class="a-link-normal s-no-hover s-underline-text a-text-normal" href="${href}">` +
        mainPrice(opts.price, sym) +
        `</a>${unit}${refHtml}</div>`,
    );
  }
  const deal = opts.deal
    ? `<div class="a-row a-spacing-micro"><span class="a-badge" aria-labelledby="${asin}-deal"><span class="a-badge-label"><span class="a-badge-label-inner a-text-ellipsis"><span class="a-badge-text" id="${asin}-deal" data-a-badge-color="sx-white">${opts.deal}</span></span></span></span></div>`
    : '';
  const low30 = opts.low30
    ? `<div class="a-row"><span class="a-size-small a-color-secondary">Lowest price in 30 days</span></div>`
    : '';
  const sponsored = opts.sponsored
    ? `<div class="a-row a-spacing-micro"><span class="puis-label-popover-default"><span class="a-color-secondary">Sponsored</span></span></div>`
    : '';
  return (
    `<div role="listitem" data-asin="${asin}" data-index="${opts.index || 0}" data-component-type="s-search-result" ` +
    `class="sg-col-4-of-24 sg-col-4-of-12 s-result-item s-asin sg-col-4-of-16 sg-col s-widget-spacing-small${opts.sponsored ? ' AdHolder' : ''}">` +
    `<div class="sg-col-inner"><div cel_widget_id="MAIN-SEARCH_RESULTS-${opts.index || 0}" class="s-widget-container">` +
    `<div class="puis-card-container s-card-container"><div class="a-section a-spacing-base">` +
    `<div class="s-product-image-container"><span data-component-type="s-product-image"><a class="a-link-normal s-no-outline" href="${href}"><div class="a-section aok-relative s-image-square-aspect"><img class="s-image" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" /></div></a></span></div>` +
    `<div class="a-section a-spacing-small puis-padding-left-small puis-padding-right-small">` +
    sponsored +
    `<div data-cy="title-recipe" class="a-section a-spacing-none puis-padding-right-small s-title-instructions-style">` +
    `<h2 class="a-size-base-plus a-spacing-none a-color-base a-text-normal"><a class="a-link-normal s-line-clamp-4 s-link-style a-text-normal" href="${href}"><span>${opts.title || 'Made-up product ' + asin}</span></a></h2></div>` +
    `<div data-cy="reviews-block" class="a-section a-spacing-none a-spacing-top-micro"><div class="a-row a-size-small"><span aria-label="4.5 out of 5 stars">4.5</span></div></div>` +
    deal +
    `<div data-cy="price-recipe" class="a-section a-spacing-none a-spacing-top-small s-price-instructions-style">` +
    priceBlock.join('') +
    low30 +
    `</div>` +
    (opts.prime || '') +
    (opts.coupon
      ? `<div data-cy="coupon-recipe" class="a-section a-spacing-none a-spacing-top-mini">${opts.coupon}</div>`
      : '') +
    `<div data-cy="delivery-recipe" class="a-section a-spacing-none a-spacing-top-micro"><div class="a-row a-size-base a-color-secondary"><span>FREE delivery</span></div></div>` +
    (opts.extra || '') +
    `</div></div></div></div></div></div>`
  );
}

/** Coupon markup in the shapes Amazon uses. */
const coupons = {
  saveOld: (amount) =>
    `<div class="a-row a-size-base"><span class="a-size-base s-highlighted-text-padding s-coupon-highlight-color aok-inline-block">Save ${amount}</span> <span class="a-color-base">with coupon</span></div>`,
  youPay: (amount, word = 'coupon') =>
    `<div class="a-row a-size-base"><span class="a-color-base">You pay </span><span class="a-color-price a-text-bold">${amount}</span><span class="a-color-base"> with ${word}</span></div>`,
  applied: (amount, word = 'coupon') =>
    `<div class="a-row a-size-base"><span class="s-coupon-highlight-color">${amount} off ${word} applied</span></div>`,
  voucher: (amount) =>
    `<div class="a-row a-size-base"><span class="s-coupon-highlight-color">Save ${amount}</span> <span>with voucher</span></div>`,
  /** A visible coupon plus a hidden duplicate with a different value, as Amazon's page keeps. */
  withHiddenCopy: (visible, hidden) =>
    `<div class="a-row a-size-base aok-hidden"><span class="s-coupon-highlight-color">Save ${hidden}</span> <span>with coupon</span></div>` +
    `<div class="a-row a-size-base" style="display:none"><span>Save ${hidden} with coupon</span></div>` +
    `<div class="a-row a-size-base"><span class="s-coupon-highlight-color">Save ${visible}</span> <span>with coupon</span></div>`,
};

module.exports = { ABROAD, money, splitPrice, mainPrice, textPrice, searchCard, coupons, SYMBOLS };

/** A search results page with Amazon's main parts: results bar, filters, results and pages. */
function searchPage({
  query = 'desk lamp',
  page = 1,
  lastPage = 5,
  cards = [],
  store = 'us',
  autoLoad = false,
}) {
  const q = encodeURIComponent(query).replace(/%20/g, '+');
  const sym = SYMBOLS[store];
  const pager = [];
  if (!autoLoad) {
    pager.push(`<div class="s-pagination-strip" role="navigation" aria-label="pagination">`);
    if (page > 1) {
      pager.push(
        `<a href="/s?k=${q}&page=${page - 1}" class="s-pagination-item s-pagination-previous s-pagination-button">Previous</a>`,
      );
    }
    for (let p = 1; p <= lastPage; p++) {
      pager.push(
        p === page
          ? `<span class="s-pagination-item s-pagination-selected" aria-current="page">${p}</span>`
          : `<a href="/s?k=${q}&page=${p}" class="s-pagination-item s-pagination-button">${p}</a>`,
      );
    }
    pager.push(
      page < lastPage
        ? `<a href="/s?k=${q}&page=${page + 1}" class="s-pagination-item s-pagination-next s-pagination-button">Next</a>`
        : `<span class="s-pagination-item s-pagination-next s-pagination-disabled">Next</span>`,
    );
    pager.push(`</div>`);
  }
  return `<!doctype html>
<html lang="en-${store === 'uk' ? 'gb' : 'us'}">
<head><meta charset="utf-8"><title>Amazon search: ${query}</title></head>
<body>
<div id="a-page">
<div id="search">
<span data-component-type="s-result-info-bar" class="rush-component"><div class="a-section a-spacing-small s-desktop-toolbar"><div class="sg-row"><span>${(page - 1) * 16 + 1}-${page * 16} of over 1,000 results for </span><span class="a-color-state a-text-bold">"${query}"</span></div></div></span>
<div class="s-desktop-width-max s-desktop-content s-wide-grid-style sg-row">
<div class="sg-col-4-of-24 sg-col-4-of-12 s-matching-dir sg-col-4-of-16 sg-col sg-col-4-of-20"><div id="s-refinements" class="a-section a-spacing-none">
<div id="p_n_pct-off-with-tax-title" class="a-section a-spacing-small"><span class="a-size-base a-color-base puis-bold-weight-text">Discount</span></div>
<ul class="a-unordered-list a-nostyle a-vertical a-spacing-medium">
<li><span class="a-list-item"><a class="a-link-normal s-navigation-item" href="/s?k=${q}&rh=p_n_pct-off-with-tax%3A1000001"><span class="a-size-base a-color-base">10% off or more</span></a></span></li>
<li><span class="a-list-item"><a class="a-link-normal s-navigation-item" href="/s?k=${q}&rh=p_n_pct-off-with-tax%3A1000002"><span class="a-size-base a-color-base">25% off or more</span></a></span></li>
<li><span class="a-list-item"><a class="a-link-normal s-navigation-item" href="/s?k=${q}&rh=p_n_pct-off-with-tax%3A1000003"><span class="a-size-base a-color-base">50% off or more</span></a></span></li>
</ul></div></div>
<div class="sg-col-20-of-24 s-matching-dir sg-col-16-of-20 sg-col sg-col-8-of-12 sg-col-12-of-16"><div class="sg-col-inner">
<div class="s-main-slot s-result-list s-search-results sg-row">
<div class="sg-col-20-of-24 s-result-item s-flex-full-width" data-component-type="s-messaging-widget-results-header"><div class="sg-col-inner"><h2 class="a-size-medium-plus a-spacing-none a-color-base a-text-bold">Results</h2></div></div>
${cards.join('\n')}
<div class="sg-col-20-of-24 s-result-item s-flex-full-width AdHolder" data-component-type="sp-sponsored-result"><div class="sg-col-inner"><span class="a-size-medium-plus">Sponsored</span><div>Made-up brand banner ${sym}</div></div></div>
<div class="sg-col-20-of-24 s-result-item s-flex-full-width" data-component-type="s-searchgrid-carousel"><div class="sg-col-inner"><h2 class="a-size-medium-plus">Top rated from our brands</h2></div></div>
<div class="sg-col-20-of-24 s-result-item s-flex-full-width" data-component-type="s-pagination"><div class="sg-col-inner"><span class="s-pagination-container">${pager.join('')}</span></div></div>
</div></div></div></div></div></div>
</body></html>
`;
}

/** A product page price block. opts: asin, title, price, ref, coupon, primeOnly, low30, deal, yearLow, currency */
function productPage(opts) {
  const sym = opts.currency || SYMBOLS[opts.store || 'us'];
  const ref = opts.ref
    ? `<span class="a-size-small aok-offscreen"> ${opts.ref.label} ${money(opts.ref.amount, sym)} </span><span class="a-size-small a-color-secondary aok-align-center basisPrice">${opts.ref.label} <span class="a-price a-text-price" data-a-size="s" data-a-strike="true" data-a-color="secondary"><span class="a-offscreen">${money(opts.ref.amount, sym)}</span><span aria-hidden="true">${money(opts.ref.amount, sym)}</span></span></span>`
    : '';
  const savings = opts.ref
    ? `<span class="a-size-large a-color-price savingPriceOverride aok-align-center reinventPriceSavingsPercentageMargin savingsPercentage">-${Math.round((1 - opts.price / opts.ref.amount) * 100)}%</span>`
    : '';
  return `<!doctype html>
<html lang="en-us"><head><meta charset="utf-8"><title>${opts.title || 'Made-up product'}</title></head>
<body><div id="a-page"><div id="dp" class="a-container">
<div id="centerCol" class="centerColAlign">
<div id="title_feature_div"><h1 id="title"><span id="productTitle">${opts.title || 'Made-up product'}</span></h1></div>
${opts.deal ? `<div id="dealBadge_feature_div"><span class="a-size-small dealBadgeTextColor a-text-bold">${opts.deal}</span></div>` : ''}
<div id="apex_desktop" class="celwidget">
<div id="corePriceDisplay_desktop_feature_div" class="celwidget">
<div class="a-section a-spacing-none aok-align-center aok-relative">${savings}
<span class="a-price aok-align-center reinventPricePriceToPayMargin priceToPay" data-a-size="xl" data-a-color="base"><span class="a-offscreen">${money(opts.price, sym)}</span>${splitPrice(opts.price, sym)}</span></div>
<div class="a-section a-spacing-small aok-align-center">${ref}</div>
${opts.low30 ? '<div class="a-section"><span class="a-size-small a-color-secondary">Lowest price in 30 days</span></div>' : ''}
${opts.primeOnly ? '<div id="primeExclusivePricingMessage" class="a-section"><span>Prime Member Price</span></div>' : ''}
</div>
${opts.coupon ? `<div id="promoPriceBlockMessage_feature_div"><div class="a-section">${opts.coupon}</div></div>` : ''}
${opts.yearLow ? `<div id="priceHistory_feature_div" class="a-section"><span class="a-size-small">Lowest price in the last 365 days: ${money(opts.yearLow, sym)}</span></div>` : ''}
</div>
<div id="feature-bullets"><ul><li>Made-up feature text.</li></ul></div>
</div></div></div></body></html>
`;
}

function captchaPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Robot check</title></head><body>
<div class="a-container"><h4>Enter the characters you see below</h4>
<form method="get" action="/errors/validateCaptcha"><input id="captchacharacters" name="field-keywords" type="text"><button type="submit">Continue shopping</button></form></div>
</body></html>
`;
}

module.exports.searchPage = searchPage;
module.exports.productPage = productPage;
module.exports.captchaPage = captchaPage;

/** One wishlist item. opts: id, asin, title, price, drop: { pct, was }, ref, coupon, currency */
function wishlistItem(opts) {
  const sym = opts.currency || '$';
  const drop = opts.drop
    ? `<div class="a-row itemPriceDrop"><span class="a-text-bold">Price dropped ${opts.drop.pct}%</span><span class="a-size-small"> (was ${money(opts.drop.was, sym)} when added to List)</span></div>`
    : '';
  const ref = opts.ref
    ? `<div class="a-row"><span class="a-size-small a-color-secondary">${opts.ref.label} </span>${textPrice(opts.ref.amount, sym)}</div>`
    : '';
  const price =
    opts.price != null
      ? `<div id="itemPrice_${opts.id}" class="a-row a-spacing-small">${mainPrice(opts.price, sym)}</div>`
      : `<div class="a-row"><span class="a-color-price">Currently unavailable.</span></div>`;
  return (
    `<li data-id="LISTMADEUP" data-itemid="${opts.id}" data-price="${opts.price != null ? opts.price : '-Infinity'}" ` +
    `data-reposition-action-params='{"itemExternalId":"ASIN:${opts.asin}|ATVPDKIKX0DER","listType":"wishlist","sid":"000-0000000-0000000"}' class="a-spacing-none g-item-sortable">` +
    `<span class="a-list-item"><div id="itemMain_${opts.id}" class="a-fixed-left-grid a-spacing-none"><div class="a-fixed-left-grid-inner">` +
    `<div class="a-fixed-left-grid-col a-col-right"><div id="itemInfo_${opts.id}" class="a-fixed-right-grid">` +
    `<h2 class="a-size-base"><a id="itemName_${opts.id}" class="a-link-normal" title="${opts.title}" href="/dp/${opts.asin}/?coliid=${opts.id}">${opts.title}</a></h2>` +
    price +
    ref +
    drop +
    (opts.coupon || '') +
    `</div></div></div></div></span></li>`
  );
}

function wishlistPage({ items, more }) {
  return `<!doctype html>
<html lang="en-us"><head><meta charset="utf-8"><title>Made-up list</title></head>
<body><div id="a-page"><div id="wishlist-page">
<div id="wl-list-info"><span id="profile-list-name">Made-up list</span></div>
<div id="item-page-wrapper"><div id="wl-item-view">
<ul id="g-items" class="a-unordered-list a-nostyle a-vertical a-spacing-none g-items-section">
${items.join('\n')}
</ul>
${more ? `<input type="hidden" name="showMoreUrl" value="${more}" class="showMoreUrl">` : '<div id="endOfListMarker"></div>'}
</div></div></div></div></body></html>
`;
}

/** What Amazon returns when the list loads more items. */
function wishlistMore({ items, more }) {
  return `<ul>${items.join('\n')}</ul>${more ? `<input type="hidden" name="showMoreUrl" value="${more}" class="showMoreUrl">` : '<div id="endOfListMarker"></div>'}`;
}

module.exports.wishlistItem = wishlistItem;
module.exports.wishlistPage = wishlistPage;
module.exports.wishlistMore = wishlistMore;
