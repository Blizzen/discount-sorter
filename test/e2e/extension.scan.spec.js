'use strict';

const { test, expect } = require('@playwright/test');
const { routeFixtures, launchExtension, defaultResolve } = require('./helpers.js');

test.setTimeout(60000);

let context;
let page;
let log;
let takeErrors;

async function open(url, resolve = defaultResolve) {
  ({ context, takeErrors } = await launchExtension());
  log = [];
  await routeFixtures(context, resolve, log);
  page = await context.newPage();
  await page.goto(url);
  await expect(page.locator('.ds-strip')).toBeVisible();
}

const searchRequests = () => log.filter((u) => /\/s\?.*page=/.test(u));

test.afterEach(async () => {
  await context.close();
});

test('adds the next 3 pages one at a time, tagged, with a note where to continue', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp');
  const times = [];
  page.on('request', (r) => {
    if (/page=/.test(r.url())) times.push(Date.now());
  });
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText('Added pages 2 to 4: 12 more results', { timeout: 20000 });
  await expect(note.getByRole('link', { name: 'Continue on page 5' })).toHaveAttribute(
    'href',
    /page=5/,
  );
  expect(searchRequests()).toHaveLength(3);
  for (let i = 1; i < times.length; i++)
    expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(950);
  await expect(page.locator('[data-asin="B0TEST0301"] .ds-page-tag')).toHaveText('p.3');
  // The repeated item from page 2 is not added twice.
  await expect(page.locator('[data-asin="B0TEST0002"]')).toHaveCount(1);
  await expect(page.locator('.ds-status')).toContainText('22 results loaded');
  await expect(page.locator('[data-asin="B0TEST0201"] .ds-badge')).toHaveText('−35% vs Typical');
});

test('keyboard focus stays on Cancel while the pages load', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp');
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeFocused();
  await cancel.evaluate((b) => (b.dataset.testMark = 'first'));
  await expect(page.getByRole('status').filter({ hasText: 'Loading page 3 (2 of 3)' })).toBeVisible(
    { timeout: 10000 },
  );
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveAttribute('data-test-mark', 'first');
  // Page 3 is merged in; the scan waits before asking for page 4.
  await expect(page.locator('[data-ds-page="3"]').first()).toBeAttached({ timeout: 10000 });
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveAttribute('data-test-mark', 'first');
  await expect(page.locator('.ds-scan-area [role="status"]')).toHaveCount(1);
});

/** Starts a scan, and once page 2 is there, scrolls down into the results. */
async function scanAndScroll() {
  await open('https://www.amazon.com/s?k=desk+lamp');
  await page.addStyleTag({ content: '.s-main-slot > * { min-height: 600px }' });
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.locator('[data-ds-page="2"]').first()).toBeAttached({ timeout: 10000 });
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 2500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(2000);
  await page.waitForTimeout(200);
}
/** Where the results are on the screen. The strip above them can change its height by a few px. */
const resultsTop = () =>
  page.locator('[data-asin="B0TEST0002"]').evaluate((n) => n.getBoundingClientRect().top);

test('the end of a scan does not scroll the page, with focus still on Cancel', async () => {
  await scanAndScroll();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const before = await resultsTop();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText('Added pages 2 to 4', { timeout: 20000 });
  await expect(note.getByRole('link', { name: 'Continue on page 5' })).toBeFocused();
  await page.waitForTimeout(300);
  expect(Math.abs((await resultsTop()) - before)).toBeLessThan(2);
});

test('the end of a scan leaves focus and the page alone when focus was elsewhere', async () => {
  await scanAndScroll();
  await page.evaluate(() => {
    document.activeElement.blur();
  });
  const before = await resultsTop();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText('Added pages 2 to 4', { timeout: 20000 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.activeElement.tagName)).toBe('BODY');
  expect(Math.abs((await resultsTop()) - before)).toBeLessThan(2);
});

test('adds at most 3 pages per search, then points to the next page', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp');
  const scan = page.getByRole('button', { name: 'Add next 3 pages' });
  await scan.click();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText(
    'Added pages 2 to 4: 12 more results, tagged with their page number. The scan adds up to 3 pages per search.',
    { timeout: 20000 },
  );
  await expect(note.getByRole('link', { name: 'Continue on page 5' })).toBeFocused();
  await expect(scan).toBeDisabled();
  // Even if the button were enabled again, a click would not load more pages.
  await scan.evaluate((b) => (b.disabled = false));
  await scan.click();
  await expect(scan).toBeDisabled();
  await expect(note.getByRole('link', { name: 'Continue on page 5' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(searchRequests()).toHaveLength(3);
});

test('after Cancel, the next click loads only the pages left', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp');
  const scan = page.getByRole('button', { name: 'Add next 3 pages' });
  await scan.click();
  await expect(page.locator('[data-ds-page="2"]').first()).toBeAttached({ timeout: 10000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.ds-scan-note')).toContainText('Stopped. Added page 2');
  await expect(scan).toBeEnabled();
  await scan.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Loading page 3 (2 of 3)' }),
  ).toBeVisible();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText('Added pages 2 to 4: 12 more results', { timeout: 20000 });
  await expect(note.getByRole('link', { name: 'Continue on page 5' })).toBeVisible();
  await expect(scan).toBeDisabled();
  expect(searchRequests().map((u) => new URL(u).searchParams.get('page'))).toEqual(['2', '3', '4']);
});

test('new results shown in place start a new count', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp');
  const scan = page.getByRole('button', { name: 'Add next 3 pages' });
  await scan.click();
  await expect(page.locator('.ds-scan-note')).toContainText('Added pages 2 to 4', {
    timeout: 20000,
  });
  await expect(scan).toBeDisabled();
  // Amazon shows new results in place: a new address and a fresh list without the added pages.
  await page.evaluate(() => {
    history.pushState({}, '', '/s?k=desk+lamp&rh=p_n_made_up');
    const slot = document.querySelector('.s-main-slot');
    const next = slot.cloneNode(true);
    next.querySelectorAll('[data-ds-page]').forEach((n) => n.remove());
    slot.replaceWith(next);
  });
  await expect(scan).toBeEnabled();
  await expect(page.locator('.ds-scan-note')).toHaveCount(0);
  await scan.click();
  await expect(page.locator('.ds-scan-note')).toContainText('Added pages 2 to 4', {
    timeout: 20000,
  });
  expect(searchRequests()).toHaveLength(6);
});

test('Cancel stops the scan', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp');
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.locator('[data-ds-page="2"]').first()).toBeAttached({ timeout: 10000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText('Stopped. Added page 2: 4 more results');
  await expect(note.getByRole('link', { name: 'Continue on page 3' })).toBeVisible();
  expect(searchRequests()).toHaveLength(1);
});

test('stops at a captcha page', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp', (u) =>
    /page=3/.test(u.search) ? 'captcha.html' : null,
  );
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  const note = page.locator('.ds-scan-note');
  await expect(note).toContainText('Amazon asked for a captcha check, so the scan stopped.', {
    timeout: 15000,
  });
  await expect(note).toContainText('Added page 2');
  expect(searchRequests()).toHaveLength(2);
});

test('an unexpected error stops the scan and is in the console, without page content', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp', (u) =>
    /page=2/.test(u.search) ? 'search-us-bad-link.html' : null,
  );
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.locator('.ds-scan-note')).toContainText('A page could not be loaded');
  const [error, ...more] = takeErrors();
  expect(error).toMatch(/^Discount Sorter: TypeError: /);
  expect(error).not.toContain('made-up');
  expect(more).toEqual([]);
});

test('says when the last page is reached', async () => {
  await open('https://www.amazon.com/s?k=desk+lamp&page=4');
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.locator('.ds-scan-note')).toContainText(
    'Added page 5: 4 more results, tagged with their page number. That was the last page.',
    { timeout: 15000 },
  );
  await expect(page.getByRole('button', { name: 'Add next 3 pages' })).toBeDisabled();
});

test('works on result pages without page links (auto-loading results)', async () => {
  await open('https://www.amazon.com/s?k=auto+lamp', (u) =>
    /k=auto/.test(u.search) && !/page=/.test(u.search) ? 'search-us-autoload.html' : null,
  );
  await page.getByRole('button', { name: 'Add next 3 pages' }).click();
  await expect(page.locator('.ds-scan-note')).toContainText('Added pages 2 to 4', {
    timeout: 20000,
  });
  expect(searchRequests().map((u) => new URL(u).searchParams.get('page'))).toEqual(['2', '3', '4']);
});
