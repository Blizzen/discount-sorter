'use strict';

// Test pages are served under the real store addresses, but every request is answered from
// test/fixtures. Nothing reaches the network.

const fs = require('node:fs');
const path = require('node:path');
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
 * The answer to a request: { status, body }, or null when the address is not a store and the
 * request must be refused. resolve(url) returns a file name, or null for the default answer.
 */
async function answerFor(url, resolve = defaultResolve) {
  const u = new URL(url);
  if (!/^www\.amazon\.(com|ca|co\.uk|com\.au)$/.test(u.hostname)) return null;
  const file = (await resolve(u)) || defaultResolve(u);
  if (!file) return { status: 404, body: 'not found' };
  return { status: 200, body: fs.readFileSync(path.join(fixtures, file), 'utf8') };
}

/** Answers every request from test/fixtures, see answerFor. */
async function routeFixtures(context, resolve = defaultResolve, log = []) {
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    log.push(url);
    // Extension pages load their own files.
    if (url.startsWith('chrome-extension:') || url.startsWith('moz-extension:'))
      return route.continue();
    const answer = await answerFor(url, resolve);
    if (!answer) return route.abort();
    return route.fulfill({ ...answer, contentType: 'text/html; charset=utf-8' });
  });
  return log;
}

/**
 * Collects the errors in our code on the pages of a context. browser.close() then fails with
 * them. A test that causes one on purpose takes it out with takeErrors().
 */
function watchErrors(context, browser = context) {
  const errors = [];
  context.on('console', (message) => {
    // Chrome itself catches errors in listeners for storage changes, and writes the second one.
    if (/^(Discount Sorter|Error in event handler):/.test(message.text())) {
      errors.push(message.text());
    }
  });
  context.on('weberror', (webError) => {
    const { message, stack } = webError.error();
    // Only Chromium has the message in the stack too.
    errors.push(stack.includes(message) ? stack : `${message}\n${stack}`);
  });
  const close = browser.close.bind(browser);
  browser.close = async () => {
    await close();
    failOn(errors);
  };
  return () => errors.splice(0);
}

/** Fails the test that is running when there are errors left. */
function failOn(errors) {
  if (!errors.length) return;
  const err = new Error('Errors in our code:\n' + errors.splice(0).join('\n'));
  err.stack = ''; // The stacks of the errors themselves are what matters.
  throw err;
}

async function launchExtension() {
  const extPath = path.join(root, 'dist', 'chrome');
  // An empty path means a temporary profile, which Playwright deletes on close.
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
  });
  return { context, takeErrors: watchErrors(context) };
}

/**
 * Runs the userscript build in Playwright's Firefox, with a small stand-in for the script
 * manager's storage. The Firefox add-on has its own tests, see firefox.js.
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
    // Playwright shows an error object in Firefox's console without its message.
    const { warn } = console;
    console.warn = (...args) => warn(args.join(' '));
  });
  await context.addInitScript({ content: script });
  return { browser, context, takeErrors: watchErrors(context, browser) };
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
  answerFor,
  routeFixtures,
  failOn,
  launchExtension,
  launchUserscript,
  fixtures,
};
