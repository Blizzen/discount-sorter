'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const { routeFixtures, launchExtension, extensionId } = require('./helpers.js');

let context;
let page;

test.beforeEach(async () => {
  ({ context } = await launchExtension());
  await routeFixtures(context);
  page = await context.newPage();
});

test.afterEach(async () => {
  await context.close();
});

async function axe(p, include = '.ds-ui') {
  const result = await new AxeBuilder({ page: p }).include(include).analyze();
  return result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

test('search page parts pass an accessibility check, pop-up open', async () => {
  await page.goto('https://www.amazon.com/s?k=desk+lamp');
  await expect(page.locator('.ds-strip')).toBeVisible();
  await page.getByRole('button', { name: 'More filters' }).click();
  await page.locator('[data-asin="B0TEST0005"] .ds-badge').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('every strip control can be reached with Tab', async () => {
  await page.goto('https://www.amazon.com/s?k=desk+lamp');
  await page.getByRole('button', { name: 'More filters' }).click();
  await page.getByLabel('Order these results').focus();
  const names = [];
  for (let i = 0; i < 14; i++) {
    names.push(
      await page.evaluate(() => {
        const a = document.activeElement;
        return a.closest('label') ? a.closest('label').textContent.trim() : a.textContent.trim();
      }),
    );
    await page.keyboard.press('Tab');
  }
  for (const want of [
    'Order these results',
    'At least',
    'Hide sponsored',
    'Add next 3 pages',
    '10% or more',
    '25% or more',
    '50% or more',
    'More filters',
    'Saved at least',
    'Coupons only',
    'Deals only',
    'Dim instead of hide',
    'Got it',
  ]) {
    expect(names.some((n) => n.startsWith(want))).toBe(true);
  }
});

test('product card and wishlist strip pass an accessibility check', async () => {
  await page.goto('https://www.amazon.com/dp/B0TEST0002');
  await page.getByRole('button', { name: /Explain this price/ }).click();
  expect(await axe(page)).toEqual([]);
  await page.goto('https://www.amazon.com/hz/wishlist/ls/MADEUPLIST');
  await expect(page.locator('.ds-wishlist-strip')).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('toolbar pop-up passes an accessibility check', async () => {
  const id = await extensionId(context);
  await page.goto(`chrome-extension://${id}/popup/popup.html`);
  await page.locator('summary').click();
  expect(await axe(page, 'body')).toEqual([]);
});
