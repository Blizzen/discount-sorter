'use strict';

const { test, expect } = require('@playwright/test');
const { launchAddon, skipReason, popupUrl } = require('./firefox.js');
const { version } = require('../../package.json');

// The first start of Firefox on a machine can take a while.
test.setTimeout(120000);

const M = '−';
const SEARCH = 'https://www.amazon.com/s?k=desk+lamp';
const BADGE = '[data-asin="B0TEST0002"] .ds-badge';
let firefox;

test.beforeEach(() => {
  const reason = skipReason();
  test.skip(reason !== '', reason);
});

test.afterEach(async () => {
  if (firefox) await firefox.close();
  firefox = null;
});

/** Starts Firefox and opens an address, once the add-on has added the given part. */
async function open(url, part, resolve) {
  firefox = await launchAddon(resolve);
  const page = await firefox.open(url);
  await shows(page, part, /./);
  return page;
}

/** Waits until the first match has the text. */
function shows(page, selector, text) {
  const poll = expect.poll(() => page.text(selector), { message: selector, timeout: 20000 });
  return text instanceof RegExp ? poll.toMatch(text) : poll.toBe(text);
}

test('search: badges, status line and the 1-year low in the pop-up', async () => {
  const page = await open(SEARCH, '.ds-status');
  await shows(page, BADGE, `${M}33% vs Typical`);
  await shows(
    page,
    '.ds-status',
    `10 results on this page · 1 sponsored hidden · best deal ${M}70%`,
  );
  await page.click(BADGE);
  await shows(page, '.ds-yearlow', '1-year low: $24.99. The price now is 20% above it.');
});

test('search: prices in another currency keep it', async () => {
  const page = await open(SEARCH, '.ds-status', (u) =>
    u.pathname === '/s' ? 'search-us-abroad.html' : null,
  );
  await shows(page, '[data-asin="B0TESTVN01"] .ds-coupon', `Coupon ${M}VND\u00a050,000`);
  await page.click('[data-asin="B0TESTVN03"] .ds-badge');
  await shows(
    page,
    '.ds-math',
    'Typical priceVND\u00a0200,000Price nowVND\u00a0150,000You saveVND\u00a050,000 (25%)',
  );
  await shows(page, 'option[value="saved"]', 'VND saved');
});

test('search: adds the next 3 pages', async () => {
  const page = await open(SEARCH, '.ds-strip');
  await page.click('.ds-strip button', 'Add next 3 pages');
  await shows(page, '.ds-scan-note', /^Added pages 2 to 4: 12 more results/);
  await shows(page, '[data-asin="B0TEST0301"] .ds-page-tag', 'p.3');
});

test('search: Cancel stops a request that has no answer yet', async () => {
  const never = new Promise(() => {});
  const page = await open(SEARCH, '.ds-strip', (u) => (u.searchParams.has('page') ? never : null));
  const pages = () => firefox.log.filter((url) => /page=/.test(url)).length;
  await page.click('.ds-strip button', 'Add next 3 pages');
  await expect.poll(pages, { timeout: 20000 }).toBe(1);
  await page.click('.ds-strip button', 'Cancel');
  await shows(page, '.ds-scan-note', 'Stopped. No pages added. Continue on page 2');
  expect(pages()).toBe(1);
});

test('search: the order is kept after a reload', async () => {
  const page = await open(SEARCH, '.ds-strip');
  await page.run(() => {
    const order = document.querySelector('.ds-strip select');
    order.value = 'pct';
    order.dispatchEvent(new Event('change'));
  });
  await page.reload();
  await shows(page, BADGE, `${M}33% vs Typical`);
  expect(await page.run(() => document.querySelector('.ds-strip select').value)).toBe('pct');
  expect(
    await page.run(() => document.querySelector('.s-main-slot > [data-asin]').dataset.asin),
  ).toBe('B0TEST0003');
});

test('product page: the card explains the price', async () => {
  const page = await open('https://www.amazon.com/dp/B0TEST0002', '.ds-card-summary');
  await shows(page, '.ds-card-summary', new RegExp(`${M}33% vs Typical`));
  await page.click('.ds-card button', 'Explain this price');
  await shows(page, '.ds-card-body', /1-year low: \$24\.99/);
});

test('wishlist: loads the whole list', async () => {
  const page = await open('https://www.amazon.com/hz/wishlist/ls/MADEUPLIST', '.ds-wishlist-strip');
  await shows(page, '[data-itemid="I0001MADEUP"] .ds-badge', `${M}40% since added`);
  await page.click('.ds-wishlist-strip button', 'Load the whole list');
  await shows(page, '.ds-scan-note', 'Loaded the whole list: 8 items.');
});

test('toolbar pop-up: a setting reaches an open Amazon tab', async () => {
  const page = await open(SEARCH, '.ds-strip');
  const popup = await firefox.open(popupUrl);
  await shows(popup, '#version', `Version ${version}.`);
  await popup.click('#compact');
  await shows(page, BADGE, `${M}33%`);
});
