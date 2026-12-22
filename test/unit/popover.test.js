'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');

setupDom(
  '<!doctype html><html><body><a href="#">page link</a><button>Badge</button></body></html>',
);
const DS = loadLib();

const tab = (shiftKey) => {
  const e = new globalThis.KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  globalThis.document.activeElement.dispatchEvent(e);
  return e.defaultPrevented;
};

test('Shift+Tab right after opening stays inside the pop-up', () => {
  const box = DS.popover.open(globalThis.document.querySelector('button'), () => ({
    title: 'Details',
    body: [DS.el('a', { href: '#x' }, 'last')],
  }));
  assert.equal(globalThis.document.activeElement, box);
  assert.equal(tab(true), true, 'the browser would have moved focus to the page behind');
  assert.equal(globalThis.document.activeElement.textContent, 'last');
  assert.equal(tab(false), true);
  assert.equal(globalThis.document.activeElement.className, 'ds-pop-close');
  assert.equal(tab(true), true);
  assert.equal(globalThis.document.activeElement.textContent, 'last');
  DS.popover.close();
});
