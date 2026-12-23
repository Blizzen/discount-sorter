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

test('search: an unexpected error is in the console, without page content', async () => {
  const page = await open(SEARCH, '.ds-strip', (u) =>
    u.searchParams.has('page') ? 'search-us-bad-link.html' : null,
  );
  await page.click('.ds-strip button', 'Add next 3 pages');
  await shows(page, '.ds-scan-note', /^A page could not be loaded/);
  expect(firefox.takeErrors()).toEqual([
    'Discount Sorter: TypeError: An address on the page is not valid',
  ]);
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

test('search: settings are saved after Back and Forward', async () => {
  const page = await open(SEARCH, '.ds-strip');
  await page.goto('https://www.amazon.com/s?k=second');
  await shows(page, '.ds-strip', /./);
  const at = (search) =>
    expect.poll(() => page.run(() => location.search), { timeout: 20000 }).toBe(search);
  await page.go(-1);
  await at('?k=desk+lamp');
  // Leaves while the write is under way. Firefox keeps the page, but never answers that write.
  await page.run(() => {
    window.addEventListener('pageshow', (event) => {
      document.title = event.persisted ? 'kept' : 'new';
    });
    const order = document.querySelector('.ds-strip select');
    order.value = 'pct';
    order.dispatchEvent(new Event('change'));
    history.forward();
  });
  await at('?k=second');
  await page.go(-1);
  await at('?k=desk+lamp');
  await expect.poll(() => page.text('title'), { timeout: 20000 }).toBe('kept');
  await page.click('.ds-strip label', 'Hide sponsored');
  await expect
    .poll(async () => {
      await page.reload();
      await shows(page, '.ds-strip', /./);
      return page.run(() => {
        const strip = document.querySelector('.ds-strip');
        return [
          strip.querySelector('select').value,
          strip.querySelector('[type=checkbox]').checked,
        ];
      });
    })
    .toEqual(['pct', false]);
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

test('toolbar pop-up: a choice is kept when the pop-up closes right after', async () => {
  const page = await open(SEARCH, '.ds-strip');
  const popup = await firefox.open(popupUrl);
  await shows(popup, '#version', `Version ${version}.`);
  const closing = popup.run(() => {
    document.getElementById('compact').click();
    window.close();
  });
  await closing.catch(() => {}); // The answer can be lost with the page.
  await shows(page, BADGE, `${M}33%`);
  await page.reload();
  await shows(page, BADGE, `${M}33%`);
});

test('settings stored by 1.0 are still in force', async () => {
  const page = await open(SEARCH, '.ds-strip');
  const popup = await firefox.open(popupUrl);
  await popup.run(() => {
    globalThis.browser.storage.sync.set({
      settings: { enabled: true, compact: true, order: 'pct' },
    });
  });
  await shows(page, BADGE, `${M}33%`);
  // Another choice leaves them as they are.
  await page.click('.ds-strip label', 'Hide sponsored');
  await page.reload();
  await shows(page, BADGE, `${M}33%`);
  const controls = () => {
    const strip = document.querySelector('.ds-strip');
    return [strip.querySelector('select').value, strip.querySelector('[type=checkbox]').checked];
  };
  expect(await page.run(controls)).toEqual(['pct', false]);
});
