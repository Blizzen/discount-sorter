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
  await page.goto('https://www.amazon.com/s?k=desk+lamp');
  await expect(page.locator('.ds-strip')).toBeVisible();
});

test.afterEach(async () => {
  await context.close();
});

const row = (asin) => page.locator(`[data-asin="${asin}"] .ds-badges`);
const items = (asin) => row(asin).locator('.ds-badge, .ds-chip:not(.ds-sr)');

test('badges read the discount against the named reference price', async () => {
  await expect(items('B0TEST0002')).toHaveText([`${M}33% vs Typical`]);
  await expect(items('B0TEST0003')).toHaveText([`${M}70% vs List`, 'Check price history']);
  await expect(items('B0TEST0001')).toHaveText(['No reference price']);
  await expect(items('B0TEST0005')).toHaveText([`${M}20% vs Typical`, `Coupon ${M}10%`]);
  await expect(items('B0TEST0006')).toHaveText(['No reference price', '$8.99 with coupon']);
  await expect(items('B0TEST0007')).toHaveText([`${M}17% vs Was`, 'Lowest in 30 days']);
  await expect(items('B0TEST0009')).toHaveText(['No reference price']);
  await expect(row('B0TEST0010')).toHaveCount(0);
});

test('prices in another currency are explained in that currency', async () => {
  await context.unrouteAll();
  await routeFixtures(context, (u) => (u.pathname === '/s' ? 'search-us-abroad.html' : null));
  await page.reload();
  await expect(items('B0TESTVN01')).toHaveText([`${M}25% vs Typical`, `Coupon ${M}VND 50,000`]);
  await expect(items('B0TESTVN02')).toHaveText([`${M}50% vs List`, `Coupon ${M}5%`]);
  await expect(items('B0TESTVN03')).toHaveText([`${M}33% vs Typical`]);
  await row('B0TESTVN02').locator('.ds-badge').click();
  const pop = page.locator('.ds-pop');
  await expect(pop).toContainText('You saveVND 262,650 (50%)');
  // 5% of 262,650 is 13,132.5, and there is nothing smaller than one dong.
  await expect(pop).toContainText(`VND 262,650 ${M} VND 13,132 = VND 249,518`);
  // The history page shows dollars, which cannot be compared.
  await expect(pop).toContainText('Amazon shows no 1-year low for this item.');
  await expect(pop).not.toContainText('$');
  await page.keyboard.press('Escape');
  // The one result in euros cannot be compared by amount, so it comes last.
  const order = page.getByLabel('Order these results');
  await expect(order.locator('option[value="saved"]')).toHaveText('VND saved');
  await order.selectOption('price');
  const asins = page.locator('.s-main-slot > [data-asin]');
  await expect
    .poll(() => asins.evaluateAll((all) => all.map((n) => n.dataset.asin.slice(-1))))
    .toEqual(['2', '1', '3']);
});

test('a card shows at most three items, Prime-only first among trust signals', async () => {
  await expect(items('B0TEST0008')).toHaveText([
    `${M}33% vs Typical`,
    `Coupon ${M}$5.00`,
    'Prime-only price',
  ]);
});

test('the badge row sits just above the price', async () => {
  const next = await row('B0TEST0002').evaluate((n) => n.nextElementSibling.dataset.cy);
  expect(next).toBe('price-recipe');
});

test('sponsored results and promo rows are hidden on first run, with a status line', async () => {
  await expect(page.locator('[data-asin="B0TEST0004"]')).toBeHidden();
  await expect(page.locator('[data-component-type="sp-sponsored-result"]')).toBeHidden();
  await expect(page.locator('[data-component-type="s-searchgrid-carousel"]')).toBeHidden();
  await expect(page.locator('[data-component-type="s-pagination"]')).toBeVisible();
  await expect(page.locator('.ds-status')).toHaveText(
    `10 results on this page · 1 sponsored hidden · best deal ${M}70%`,
  );
  await page.getByLabel('Hide sponsored').uncheck();
  await expect(page.locator('[data-asin="B0TEST0004"]')).toBeVisible();
});

test('the pop-up opens from the keyboard, explains the price and returns focus', async () => {
  const badge = row('B0TEST0002').locator('.ds-badge');
  await badge.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('median price customers paid');
  await expect(dialog).toContainText('$44.99');
  await expect(dialog.locator('.ds-yearlow')).toHaveText(
    '1-year low: $24.99. The price now is 20% above it.',
  );
  await expect(dialog.getByRole('link')).toHaveAttribute(
    'href',
    'https://www.amazon.com/dp/B0TEST0002',
  );
  await expect(badge).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(badge).toBeFocused();
  await expect(badge).toHaveAttribute('aria-expanded', 'false');
});

test('the pop-up shows the coupon math, moves nothing and closes on a click elsewhere', async () => {
  const where = () =>
    page.locator('[data-asin="B0TEST0005"]').evaluate((n) => {
      const r = n.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
    });
  const before = await where();
  await row('B0TEST0005').locator('.ds-badge').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(
    `Coupon (10% off): $20.00 ${M} $2.00 = $18.00, 28% below the Typical price.`,
  );
  expect(await where()).toEqual(before);
  await page.locator('#s-refinements').click({ position: { x: 2, y: 2 } });
  await expect(dialog).toHaveCount(0);
});

test("order these results by % off, then back to Amazon's order", async () => {
  const visibleOrder = () =>
    page
      .locator('.s-main-slot > [data-component-type="s-search-result"]:visible')
      .evaluateAll((n) => n.map((c) => c.dataset.asin.slice(-2)));
  await page.getByLabel('Order these results').selectOption('pct');
  expect(await visibleOrder()).toEqual(['03', '08', '02', '05', '06', '07', '01', '09', '10']);
  await page.getByLabel('Order these results').selectOption('price');
  expect((await visibleOrder()).slice(0, 3)).toEqual(['06', '07', '05']);
  await page.getByRole('button', { name: "Back to Amazon's order" }).click();
  expect(await visibleOrder()).toEqual(['01', '02', '03', '05', '06', '07', '08', '09', '10']);
  await expect(page.getByRole('button', { name: "Back to Amazon's order" })).toBeHidden();
});

test('filters hide, or dim, results that do not match', async () => {
  await page.getByLabel('At least').first().fill('30');
  await page.getByLabel('At least').first().press('Tab');
  await expect(page.locator('[data-asin="B0TEST0001"]')).toBeHidden();
  await expect(page.locator('[data-asin="B0TEST0002"]')).toBeVisible();
  await expect(page.locator('.ds-status')).toContainText('6 hidden by filters');
  await page.getByRole('button', { name: 'More filters' }).click();
  await page.getByLabel('Dim instead of hide').check();
  await expect(page.locator('[data-asin="B0TEST0001"]')).toBeVisible();
  await expect(page.locator('[data-asin="B0TEST0001"]')).toHaveClass(/ds-dimmed/);
  await expect(page.locator('[data-asin="B0TEST0001"] .ds-outside')).toHaveText(
    'Outside your filters',
  );
  await page.getByLabel('Coupons only').check();
  await expect(page.locator('.ds-status')).toContainText('8 dimmed by filters');
});

test('choices, the collapsed strip and the tip are remembered after a reload', async () => {
  await expect(page.locator('.ds-tip')).toBeVisible();
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(page.locator('.ds-tip')).toBeHidden();
  await page.getByLabel('Order these results').selectOption('saved');
  await page.getByRole('button', { name: 'Hide controls' }).click();
  await expect(page.getByLabel('Order these results')).toBeHidden();
  await page.reload();
  await expect(page.locator('.ds-strip')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show controls' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await page.getByRole('button', { name: 'Show controls' }).click();
  await expect(page.getByLabel('Order these results')).toHaveValue('saved');
  await expect(page.locator('.ds-tip')).toBeHidden();
});

test('Amazon reloading the results gets badges and the order applied again', async () => {
  await page.getByLabel('Order these results').selectOption('pct');
  await page.evaluate(() => {
    const slot = document.querySelector('.s-main-slot');
    const cards = [...slot.querySelectorAll('[data-component-type="s-search-result"]')];
    const fresh = cards.map((c) => {
      const copy = c.cloneNode(true);
      copy.querySelectorAll('.ds-badges').forEach((n) => n.remove());
      copy.removeAttribute('data-ds-order');
      copy.className = copy.className.replace(/\bds-\S+/g, '');
      return copy;
    });
    // Amazon order, as a fresh render would have it.
    fresh.sort((a, b) => a.dataset.index - b.dataset.index);
    const parent = slot.parentElement;
    const next = slot.cloneNode(false);
    fresh.forEach((c) => next.append(c));
    slot.remove();
    parent.append(next);
  });
  await expect(items('B0TEST0002')).toHaveText([`${M}33% vs Typical`]);
  const first = await page
    .locator('.s-main-slot > [data-component-type="s-search-result"]:visible')
    .first()
    .getAttribute('data-asin');
  expect(first).toBe('B0TEST0003');
});

test('one card that Amazon redraws keeps its place, and focus elsewhere is not lost', async () => {
  const order = () =>
    page
      .locator('.s-main-slot > [data-component-type="s-search-result"]')
      .evaluateAll((n) => n.map((c) => c.dataset.asin));
  const redraw = (asin) =>
    page.evaluate((id) => {
      const card = document.querySelector(`.s-main-slot > [data-asin="${id}"]`);
      const copy = card.cloneNode(true);
      copy.querySelectorAll('.ds-badges').forEach((n) => n.remove());
      copy.removeAttribute('data-ds-order');
      card.replaceWith(copy);
    }, asin);
  const before = await order();
  await redraw('B0TEST0002');
  await expect(items('B0TEST0002')).toHaveText([`${M}33% vs Typical`]);
  expect(await order()).toEqual(before);

  await page.getByLabel('Order these results').selectOption('pct');
  const badge = row('B0TEST0003').locator('.ds-badge');
  await badge.focus();
  await redraw('B0TEST0002');
  await expect(items('B0TEST0002')).toHaveText([`${M}33% vs Typical`]);
  await expect(badge).toBeFocused();
  await page.getByLabel('Order these results').selectOption('amazon');
  expect(await order()).toEqual(before);
});

test("Amazon's own % off filter is offered as plain links", async () => {
  const group = page.getByRole('group', { name: "Amazon's % off filter:" });
  await expect(group.getByRole('link')).toHaveText(['10% or more', '25% or more', '50% or more']);
  await expect(group.getByRole('link', { name: '25% or more' })).toHaveAttribute(
    'href',
    /rh=p_n_pct-off-with-tax%3A1000002/,
  );
  await expect(page.locator('.ds-strip select')).toHaveCount(1);
  // Moving through the choices with the keyboard never leaves the page.
  const before = page.url();
  await group.getByRole('link', { name: '10% or more' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowUp');
  await expect(group.getByRole('link', { name: '25% or more' })).toBeFocused();
  expect(page.url()).toBe(before);
});

test('UK store: RRP, vouchers and pounds', async () => {
  await page.goto('https://www.amazon.co.uk/s?k=kettle');
  await expect(items('B0TESTUK01')).toHaveText([`${M}40% vs RRP`, `Coupon ${M}10%`]);
  await expect(items('B0TESTUK02')).toHaveText([`${M}25% vs RRP`]);
  await row('B0TESTUK01').locator('.ds-badge').click();
  await expect(page.getByRole('dialog')).toContainText('£25.00');
});
