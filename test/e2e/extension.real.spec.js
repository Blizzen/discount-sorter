'use strict';

// The extension on real, scrubbed amazon.com pages from test/fixtures/real.

const { test, expect } = require('@playwright/test');
const { routeFixtures, launchExtension } = require('./helpers.js');

const M = '−';
let context;
let page;

/** Serves the real captures under the addresses they were saved from. */
function realPages(u) {
  if (
    u.pathname === '/s' &&
    u.searchParams.get('k') === 'usb c cable' &&
    !u.searchParams.has('page')
  )
    return 'real/search-us-cables.html';
  if (u.pathname === '/s' && u.searchParams.get('k') === 'earbuds')
    return 'real/search-us-earbuds.html';
  if (u.pathname === '/s' && u.searchParams.get('page') === '2') return 'real/bot-wall.html';
  const dp = u.pathname.match(/^\/dp\/([A-Z0-9]{10})/);
  if (dp) {
    const files = {
      B0HPKHYNHK: 'real/product-us-primeexcl.html',
      B08FYNN55Z: 'real/product-us-coupon.html',
      B095T14D4S: 'real/product-us-ltd.html',
      // The 1-year low for this card runs into the bot wall.
      B09N94MZG9: 'real/bot-wall.html',
    };
    return files[dp[1]] || null;
  }
  return null;
}

test.beforeEach(async () => {
  ({ context } = await launchExtension());
  await routeFixtures(context, realPages);
  page = await context.newPage();
});

test.afterEach(async () => {
  await context.close();
});

const card = (asin) => page.locator(`[data-component-type="s-search-result"][data-asin="${asin}"]`);
const row = (asin) => card(asin).locator('.ds-badges');
const items = (asin) => row(asin).locator('.ds-badge, .ds-chip:not(.ds-sr)');
const primeChips = () =>
  page.locator('.ds-badges .ds-chip:visible', { hasText: 'Prime-only price' });

test('real cables page: badges, coupon chips and no false Prime-only flags', async () => {
  await page.goto('https://www.amazon.com/s?k=usb+c+cable');
  await expect(page.locator('.ds-strip')).toBeVisible();
  await expect(items('B09N94MZG9')).toHaveText([`${M}31% vs List`, 'Limited time deal']);
  await expect(items('B0CG1LGWR6')).toHaveText([`${M}10% vs List`]);
  await expect(items('B08FYNN55Z')).toHaveText(['No reference price', '$8.99 with coupon']);
  await expect(items('B0D427SD53')).toHaveText(['No reference price', '$9.49 with coupon']);
  await expect(items('B0CFQ5T5F6')).toHaveText(['No reference price']);
  await expect(items('B088NRLMPV')).toHaveText(['No reference price']);
  await expect(card('B0DSDXHCNC')).toBeHidden();
  await page.getByLabel('Hide sponsored').uncheck();
  await expect(items('B0DSDXHCNC')).toHaveText(['No reference price']);
  await expect(primeChips()).toHaveCount(0);
});

test("real cables page: without % off links, Amazon's All Discounts filter is offered", async () => {
  await page.goto('https://www.amazon.com/s?k=usb+c+cable');
  const link = page.getByRole('link', { name: "Amazon's discount filter: All Discounts" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', /rh=p_n_deal_type%3A23566065011/);
  await expect(page.getByLabel(/Amazon's % off filter/)).toHaveCount(0);
});

test('real cables page: the scan and the 1-year low stop at the bot wall', async () => {
  await page.goto('https://www.amazon.com/s?k=usb+c+cable');
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText('Amazon asked for a captcha check, so the scan stopped.', {
    timeout: 15000,
  });
  await expect(note.getByRole('link', { name: 'Continue on page 2' })).toBeVisible();
  await row('B09N94MZG9').locator('.ds-badge').click();
  await expect(page.getByRole('dialog').locator('.ds-yearlow')).toHaveText(
    'Could not load the 1-year low: Amazon asked for a check. Open the product page instead.',
  );
});

test('real cables page: an error page stops the scan without saying it was the last page', async () => {
  await page.goto('https://www.amazon.com/s?k=usb+c+cable');
  await context.route(/\/s\?.*page=2/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: "<!doctype html><html><body><p>We're sorry. An error occurred when we tried to process your request.</p></body></html>",
    }),
  );
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText(
    'Amazon sent an error page instead of results, so the scan stopped.',
    { timeout: 15000 },
  );
  await expect(note).not.toContainText('last page');
  await expect(note.getByRole('link', { name: 'Continue on page 2' })).toBeVisible();
});

test('real earbuds page: Exclusive Prime price, Typical price and Click to see price', async () => {
  await page.goto('https://www.amazon.com/s?k=earbuds');
  await expect(page.locator('.ds-strip')).toBeVisible();
  await expect(items('B0HPKHYNHK')).toHaveText([`${M}92% vs Typical`, 'Prime-only price']);
  await expect(items('B0C1QNRGHC')).toHaveText([`${M}20% vs Typical`, 'Limited time deal']);
  await expect(items('B0FQFB8FMG')).toHaveText([`${M}20% vs List`]);
  await expect(row('B0DN45YMP6')).toHaveCount(0);
  await expect(primeChips()).toHaveCount(1);
  await page.getByLabel('Hide sponsored').uncheck();
  await expect(items('B0DD41G2NZ')).toHaveText([`${M}30% vs List`, 'Prime-only price']);
  await expect(items('B09LD1T57H')).toHaveText(['No reference price']);
  await expect(row('B0D8BZDPXB')).toHaveCount(0);
  await expect(primeChips()).toHaveCount(2);
});

test('real product page: the card appears under the price and opens', async () => {
  await page.goto('https://www.amazon.com/dp/B0HPKHYNHK');
  const toggle = page.getByRole('button', { name: /Explain this price/ });
  await expect(toggle).toContainText(`${M}92% vs Typical`);
  const productCard = page.locator('.ds-card');
  const prev = await productCard.evaluate((n) => n.previousElementSibling.id);
  expect(prev).toBe('corePriceDisplay_desktop_feature_div');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const body = productCard.locator('.ds-card-body');
  await expect(body).toBeVisible();
  await expect(body).toContainText('$249.99');
  await expect(body).toContainText('This price is for Prime members only.');
});

test('real product page with a coupon: the card counts the coupon', async () => {
  await page.goto('https://www.amazon.com/dp/B08FYNN55Z');
  const toggle = page.getByRole('button', { name: /Explain this price/ });
  await expect(toggle).toContainText(`coupon ${M}10%`);
  await toggle.click();
  await expect(page.locator('.ds-card-body')).toContainText('$8.99');
});

test('real product page: the card appears and follows the price while the page keeps changing', async () => {
  await page.addInitScript(() => {
    setInterval(() => {
      if (!document.body) return;
      const tick = document.createElement('div');
      tick.className = 'made-up-ticker';
      document.body.append(tick);
      const all = document.querySelectorAll('.made-up-ticker');
      if (all.length > 20) all[0].remove();
    }, 50);
  });
  await page.goto('https://www.amazon.com/dp/B095T14D4S');
  const summary = page.locator('.ds-card-summary');
  await expect(summary).toContainText(`${M}25% vs List`, { timeout: 3000 });
  await page.evaluate(() => {
    const whole = document.querySelector(
      '#corePriceDisplay_desktop_feature_div .priceToPay .a-price-whole',
    );
    whole.firstChild.nodeValue = '39';
  });
  await expect(summary).toContainText(`${M}50% vs List`, { timeout: 3000 });
  await expect(page.locator('.ds-card')).toHaveCount(1);
});
