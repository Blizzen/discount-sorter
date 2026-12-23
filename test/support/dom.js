'use strict';

// Loads the content script files into Node with a made-up page, in the order the browser uses.

const path = require('node:path');
const { JSDOM } = require('jsdom');
const manifest = require('../../src/manifest.firefox.json');

const srcDir = path.resolve(__dirname, '..', '..', 'src');

function setupDom(
  html = '<!doctype html><html><body></body></html>',
  url = 'https://www.amazon.com/s?k=test',
) {
  const dom = new JSDOM(html, { url, pretendToBeVisual: true });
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

module.exports = { setupDom, loadLib, fragment };
