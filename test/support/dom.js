'use strict';

// Loads the content script files into Node with a made-up page, in the order the browser uses.

const path = require('node:path');
const { inspect } = require('node:util');
const { afterEach } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const manifest = require('../../src/manifest.firefox.json');

const srcDir = path.resolve(__dirname, '..', '..', 'src');

// What went wrong in our own code. A test fails when there is anything left at its end.
const errors = [];

const warn = console.warn;
console.warn = (...args) => {
  if (args[0] === 'Discount Sorter:') errors.push(args[1]);
  else warn(...args);
};

/** The messages of the errors so far. A test that causes one on purpose takes it out with this. */
function takeErrors() {
  return errors.splice(0).map((err) => err.message);
}

afterEach(() => {
  const left = errors.splice(0);
  if (left.length)
    throw new Error('Errors in our code:\n' + left.map((e) => inspect(e)).join('\n'));
});

// Work that was still planned when the last test ended.
process.on('exit', () => {
  if (!errors.length) return;
  console.error('Errors in our code after the last test:', ...errors);
  process.exitCode = 1;
});

function setupDom(
  html = '<!doctype html><html><body></body></html>',
  url = 'https://www.amazon.com/s?k=test',
) {
  // Errors in event handlers and observers. jsdom would only print them.
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (err) => {
    if (err.type === 'unhandled-exception') errors.push(err.cause);
  });
  const dom = new JSDOM(html, { url, pretendToBeVisual: true, virtualConsole });
  const w = dom.window;
  for (const key of [
    'window',
    'document',
    'Node',
    'Element',
    'HTMLElement',
    'MutationObserver',
    'DOMParser',
    'KeyboardEvent',
    'MouseEvent',
    'Event',
    'CustomEvent',
    'location',
    'getComputedStyle',
    'requestAnimationFrame',
  ]) {
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? w : w[key],
      configurable: true,
      writable: true,
    });
  }
  return dom;
}

/** Loads the content script files, except the starter, into globalThis.DS. */
function loadLib() {
  // Work that an earlier page in the same test file still had planned must not reach this one.
  if (globalThis.DS) globalThis.DS.safely = () => {};
  globalThis.DS = {};
  for (const file of manifest.content_scripts[0].js) {
    if (file === 'main.js') continue;
    const full = path.join(srcDir, file);
    delete require.cache[full];
    require(full);
  }
  return globalThis.DS;
}

function fragment(html) {
  const div = globalThis.document.createElement('div');
  div.innerHTML = html;
  return div.firstElementChild;
}

module.exports = { setupDom, loadLib, fragment, takeErrors };
