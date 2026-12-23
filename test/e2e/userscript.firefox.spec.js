'use strict';

const { test, expect } = require('@playwright/test');
const { routeFixtures, launchUserscript } = require('./helpers.js');

test.setTimeout(60000);

const M = '−';
let browser;
let context;
let page;
let takeErrors;

test.beforeEach(async () => {
  ({ browser, context, takeErrors } = await launchUserscript());
  await routeFixtures(context);
  page = await context.newPage();
});

test.afterEach(async () => {
  await browser.close();
});

const items = (asin) =>
  page.locator(`[data-asin="${asin}"] .ds-badges`).locator('.ds-badge, .ds-chip:not(.ds-sr)');

test('search: badges, status line, pop-up and ordering', async () => {
  await page.goto('https://www.amazon.com/s?k=desk+lamp');
  await expect(page.locator('.ds-strip')).toBeVisible();
  await expect(items('B0TEST0002')).toHaveText([`${M}33% vs Typical`]);
  await expect(items('B0TEST0008')).toHaveText([
    `${M}33% vs Typical`,
    `Coupon ${M}$5.00`,
    'Prime-only price',
  ]);
  await expect(page.locator('.ds-status')).toHaveText(
    `10 results on this page · 1 sponsored hidden · best deal ${M}70%`,
  );
  const badge = page.locator('[data-asin="B0TEST0002"] .ds-badge');
  await badge.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').locator('.ds-yearlow')).toHaveText(
    '1-year low: $24.99. The price now is 20% above it.',
  );
  await page.keyboard.press('Escape');
  await expect(badge).toBeFocused();
  await page.getByLabel('Order these results').selectOption('pct');
  const first = await page
    .locator('.s-main-slot > [data-component-type="s-search-result"]:visible')
    .first()
    .getAttribute('data-asin');
  expect(first).toBe('B0TEST0003');
});

test('search: page scan adds the next 3 pages', async () => {
  await page.goto('https://www.amazon.com/s?k=desk+lamp');
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.locator('.ds-scan-note')).toContainText('Added pages 2 to 4: 12 more results', {
    timeout: 20000,
  });
});

test('an unexpected error is in the console, without page content', async () => {
  await context.unrouteAll();
  await routeFixtures(context, (u) =>
    u.searchParams.has('page') ? 'search-us-bad-link.html' : null,
  );
  await page.goto('https://www.amazon.com/s?k=desk+lamp');
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.locator('.ds-scan-note')).toContainText('A page could not be loaded');
  const [error, ...more] = takeErrors();
  expect(error).toMatch(/^Discount Sorter: TypeError: /);
  expect(error).not.toContain('made-up');
  expect(more).toEqual([]);
  // An error that nothing catches is noticed as well.
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('not caught');
    });
  });
  await expect.poll(() => takeErrors().join()).toContain('not caught');
});

test('product page card and wishlist strip', async () => {
  await page.goto('https://www.amazon.com/dp/B0TEST0002');
  await page.getByRole('button', { name: /Explain this price/ }).click();
  await expect(page.locator('.ds-card-body')).toContainText('1-year low: $24.99');
  await page.goto('https://www.amazon.com/hz/wishlist/ls/MADEUPLIST');
  await expect(page.locator('[data-itemid="I0001MADEUP"] .ds-badge')).toHaveText(
    `${M}40% since added`,
  );
});
