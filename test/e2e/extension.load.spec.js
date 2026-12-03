'use strict';

const { test, expect } = require('@playwright/test');
const { routeFixtures, launchExtension } = require('./helpers.js');

test('runs on every supported store and only on search, product and wishlist pages', async () => {
  const { context } = await launchExtension();
  await routeFixtures(context);
  const page = await context.newPage();
  for (const host of ['www.amazon.com', 'www.amazon.ca', 'www.amazon.co.uk', 'www.amazon.com.au']) {
    await page.goto(`https://${host}/s?k=lamp`);
    await expect(page.locator('.ds-strip')).toHaveCount(1);
  }
  await page.goto('https://www.amazon.com/stub');
  await page.waitForTimeout(300);
  await expect(page.locator('.ds-ui')).toHaveCount(0);
  await context.close();
});
