'use strict';

const { test, expect } = require('@playwright/test');
const { routeFixtures, launchExtension } = require('./helpers.js');

test.setTimeout(60000);

const M = '−';
let context;
let page;
let log;

test.beforeEach(async () => {
  ({ context } = await launchExtension());
  log = [];
  await routeFixtures(context, undefined, log);
  page = await context.newPage();
  await page.goto('https://www.amazon.com/hz/wishlist/ls/MADEUPLIST');
  await expect(page.locator('.ds-wishlist-strip')).toBeVisible();
});

test.afterEach(async () => {
  await context.close();
});

const items = (n) =>
  page
    .locator(`[data-itemid="I${String(n).padStart(4, '0')}MADEUP"] .ds-badges`)
    .locator('.ds-badge, .ds-chip');
const order = () =>
  page
    .locator('#g-items > li:visible')
    .evaluateAll((n) => n.map((li) => String(Number(li.dataset.itemid.slice(1, 5)))));

test('badges lead with the drop since the item was added', async () => {
  await expect(items(1)).toHaveText([`${M}40% since added`]);
  await expect(items(3)).toHaveText([`${M}10% since added`, `${M}25% vs List`]);
  await expect(items(4)).toHaveText([`${M}25% vs Typical`]);
  await expect(items(2)).toHaveText(['No reference price']);
  await expect(items(5)).toHaveCount(0);
  await expect(page.locator('.ds-wishlist-strip .ds-status')).toHaveText(
    `5 items · 3 discounted · biggest drop ${M}40%`,
  );
  await items(1).first().click();
  await expect(page.getByRole('dialog')).toContainText(
    'When you added it to this list it cost $50.00. It costs $30.00 now: $20.00 less (40%).',
  );
});

test('order by drop, and show discounted only', async () => {
  await page.getByLabel('Order this list').selectOption('dropPct');
  expect(await order()).toEqual(['1', '3', '2', '4', '5']);
  await page.getByLabel('Order this list').selectOption('pct');
  expect(await order()).toEqual(['3', '4', '1', '2', '5']);
  await page.getByLabel('Discounted only').check();
  expect(await order()).toEqual(['3', '4', '1']);
});

test('load the whole list', async () => {
  await page.getByRole('button', { name: 'Load the whole list' }).click();
  await expect(page.locator('.ds-scan-note')).toHaveText('Loaded the whole list: 8 items.', {
    timeout: 20000,
  });
  expect(log.filter((u) => /paginationToken/.test(u))).toHaveLength(2);
  await expect(items(8)).toHaveText([`${M}75% since added`]);
  await expect(page.getByRole('button', { name: 'Load the whole list' })).toBeDisabled();
});
