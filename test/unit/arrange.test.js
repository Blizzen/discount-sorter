'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');

setupDom();
const DS = loadLib();

const listOf = (names) => {
  const ul = DS.el(
    'ul',
    null,
    names.map((n) => DS.el('li', { id: 'li-' + n, tabindex: '0' }, n)),
  );
  globalThis.document.body.replaceChildren(ul);
  return ul;
};
const names = (ul) => [...ul.children].map((c) => c.textContent);
const put = (ul, order) =>
  DS.arrange(
    ul,
    order.map((n) => [...ul.children].find((c) => c.textContent === n)),
  );

test('arrange puts children in any order', () => {
  // A fixed sequence, so a failure can be repeated.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < 200; round++) {
    const all = Array.from({ length: Math.floor(random() * 12) }, (_, i) => String(i));
    const ul = listOf(all);
    const order = all
      .map((n) => [random(), n])
      .sort((a, b) => a[0] - b[0])
      .map((x) => x[1]);
    put(ul, order);
    assert.deepEqual(names(ul), order);
  }
});

test('arrange moves as few children as possible', () => {
  const cases = [
    [['a', 'b', 'c', 'd'], 0],
    [['d', 'a', 'b', 'c'], 1],
    [['b', 'c', 'd', 'a'], 1],
    [['b', 'a', 'd', 'c'], 2],
  ];
  for (const [order, moves] of cases) {
    const ul = listOf(['a', 'b', 'c', 'd']);
    let count = 0;
    const insertBefore = ul.insertBefore.bind(ul);
    ul.insertBefore = (...args) => {
      count += 1;
      return insertBefore(...args);
    };
    put(ul, order);
    assert.deepEqual(names(ul), order);
    assert.equal(count, moves, order.join(''));
  }
});

test('focus stays on an element that moves', () => {
  const ul = listOf(['a', 'b', 'c']);
  const c = ul.lastElementChild;
  c.focus();
  put(ul, ['c', 'a', 'b']);
  assert.equal(globalThis.document.activeElement, c);
});
