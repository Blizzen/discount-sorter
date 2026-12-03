'use strict';

const { test, expect } = require('@playwright/test');
const { routeFixtures, launchExtension } = require('./helpers.js');

const M = '−';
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

test('Explain this price: collapsed under the price, opens with the full explanation', async () => {
  await page.goto('https://www.amazon.com/dp/B0TEST0002');
  const toggle = page.getByRole('button', { name: /Explain this price/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText(`${M}33% vs Typical`);
  const card = page.locator('.ds-card');
  const prev = await card.evaluate((n) => n.previousElementSibling.id);
  expect(prev).toBe('corePriceDisplay_desktop_feature_div');
  await expect(card.locator('.ds-card-body')).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const body = card.locator('.ds-card-body');
  await expect(body).toContainText('median price customers paid on Amazon over the last 90 days');
  await expect(body).toContainText(
    `Coupon (10% off): $29.99 ${M} $3.00 = $26.99, 40% below the Typical price.`,
  );
  await expect(body).toContainText('lowest price in the last 30 days');
  await expect(body).toContainText('1-year low: $24.99. The price now is 20% above it.');
});

test('a product without a reference price says so', async () => {
  await page.goto('https://www.amazon.com/dp/B0TEST0001');
  const toggle = page.getByRole('button', { name: /Explain this price/ });
  await expect(toggle).toContainText('no reference price');
  await toggle.click();
  await expect(page.locator('.ds-card-body')).toContainText('Amazon shows no 1-year low');
});

test('the card follows a price change, such as picking another size', async () => {
  await page.goto('https://www.amazon.com/dp/B0TEST0002');
  await expect(page.locator('.ds-card-summary')).toContainText(`${M}33%`);
  await page.evaluate(() => {
    document.querySelector('.priceToPay .a-offscreen').textContent = '$19.99';
  });
  await expect(page.locator('.ds-card-summary')).toContainText(`${M}56%`);
  await expect(page.locator('.ds-card')).toHaveCount(1);
});
