'use strict';

// Test pages are served under the real store addresses, but every request is answered from
// test/fixtures. Nothing reaches the network.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { chromium, firefox } = require('@playwright/test');

const root = path.resolve(__dirname, '..', '..');
const fixtures = path.join(root, 'test', 'fixtures');

/**
 * Default answer for each store address:
 * /s?...page=N -> search-us-pageN.html, /s -> search-us.html (or search-uk.html on .co.uk),
 * /dp/B0TEST0002 -> product-us.html, other /dp/ -> product-plain.html.
 */
function defaultResolve(u) {
  const where = u.pathname + u.search;
  const page = where.match(/^\/s\?.*\bpage=(\d+)/);
  if (page) return `search-us-page${page[1]}.html`;
  if (/^\/s\?/.test(where))
    return u.hostname.endsWith('.co.uk') ? 'search-uk.html' : 'search-us.html';
  if (/^\/dp\/B0TEST0002/.test(where)) return 'product-us.html';
  if (/^\/dp\//.test(where)) return 'product-plain.html';
  if (/^\/stub/.test(where)) return 'stub.html';
  if (/^\/hz\/wishlist\/ls\//.test(where)) return 'wishlist.html';
  if (/paginationToken=madeup1/.test(where)) return 'wishlist-more-1.html';
  if (/paginationToken=madeup2/.test(where)) return 'wishlist-more-2.html';
  return null;
}

/**
 * Answers every request from test/fixtures. resolve(url) returns a file name, or null for 404.
 * Requests to any other host are aborted.
 */
async function routeFixtures(context, resolve = defaultResolve, log = []) {
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    log.push(url);
    // Extension pages load their own files.
    if (url.startsWith('chrome-extension:') || url.startsWith('moz-extension:'))
      return route.continue();
    const u = new URL(url);
    if (!/^www\.amazon\.(com|ca|co\.uk|com\.au)$/.test(u.hostname)) return route.abort();
    const file = resolve(u) || defaultResolve(u);
    if (!file) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: fs.readFileSync(path.join(fixtures, file), 'utf8'),
    });
  });
  return log;
}

async function launchExtension() {
  const extPath = path.join(root, 'dist', 'chrome');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-profile-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
  });
  return { context, userDataDir };
}

/**
 * Firefox cannot load an unpacked extension under Playwright, so the Firefox tests run the
 * userscript build of the same files, with a small stand-in for the script manager's storage.
 */
async function launchUserscript() {
  const browser = await firefox.launch();
  const context = await browser.newContext();
  const script = fs.readFileSync(path.join(root, 'dist', 'discount-sorter.user.js'), 'utf8');
  await context.addInitScript(() => {
    const store = new Map();
    window.GM = {
      getValue: async (key, fallback) => (store.has(key) ? store.get(key) : fallback),
      setValue: async (key, value) => {
        store.set(key, value);
      },
    };
  });
  await context.addInitScript({ content: script });
  return { browser, context };
}

/** The ID Chrome gave the unpacked extension, read from its extensions page. */
async function extensionId(context) {
  const page = await context.newPage();
  await page.goto('chrome://extensions');
  const id = await page.locator('extensions-item').first().getAttribute('id');
  await page.close();
  return id;
}

module.exports = {
  extensionId,
  defaultResolve,
  routeFixtures,
  launchExtension,
  launchUserscript,
  fixtures,
};
