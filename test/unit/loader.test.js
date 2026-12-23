'use strict';

// What PRIVACY.md promises about "Add next 3 pages" and "Load the whole list": requests only when
// asked, one at a time, 1 to 3 seconds apart, and none after anything that means stop. The real
// code runs on a stand-in clock; requests are answered here and nothing reaches the network.

const test = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib, fragment } = require('../support/dom.js');
const m = require('../support/markup.js');

const wait = stopClock();
const REQUEST_MS = 200;
const BODY_MS = 100;

const id = (n) => 'B0TEST' + String(n).padStart(4, '0');
const card = (n) => m.searchCard({ asin: id(n), price: 5 });
const item = (n) => m.wishlistItem({ id: 'I' + n, asin: id(n), title: 'x', price: 5 });

const users = {
  search: {
    url: 'https://www.amazon.com/s?k=x',
    html: () => m.searchPage({ query: 'x', cards: [card(1)], lastPage: 99 }),
    more: (n) => m.searchPage({ query: 'x', page: n + 1, cards: [card(n + 1)], lastPage: 99 }),
    button: 'Add next 3 pages',
    most: 3,
    showOther: () => globalThis.window.history.pushState({}, '', '/s?k=other'),
  },
  wishlist: {
    url: 'https://www.amazon.com/hz/wishlist/ls/MADEUPLIST',
    html: () => m.wishlistPage({ items: [item(1)], more: '/more?t=1' }),
    more: (n) => m.wishlistMore({ items: [item(n + 1)], more: `/more?t=${n + 1}` }),
    button: 'Load the whole list',
    most: 40,
    showOther: () =>
      globalThis.document
        .querySelector('#g-items')
        .replaceWith(fragment(`<ul id="g-items">${item(900)}</ul>`)),
  },
};

for (const [name, user] of Object.entries(users)) {
  let DS;
  let starts; // when each request was made
  let ends; // when it ended, also by being cancelled
  let answers; // answers by number, in place of the usual page
  let ways; // what else is different about an answer, by number

  const strip = () => globalThis.document.querySelector('.ds-strip');
  const press = (text) =>
    [...strip().querySelectorAll('button')].find((b) => b.textContent === text).click();
  const turn = async (enabled) => {
    await DS.settings.save({ enabled });
    DS[name].apply();
  };
  const note = () => strip().querySelector('.ds-scan-area').textContent;

  /** Resolves after ms, or fails at once when the request is cancelled, as in a browser. */
  const later = (ms, signal, value) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      setTimeout(resolve, ms, value);
      signal.addEventListener('abort', () => reject(signal.reason));
    });

  function open(random = 0) {
    setupDom(user.html(), user.url);
    DS = loadLib();
    starts = [];
    ends = [];
    answers = {};
    ways = {};
    Math.random = () => random;
    globalThis.fetch = async (url, { signal }) => {
      assert.equal(starts.length, ends.length, 'two requests at once');
      const n = starts.push(Date.now());
      const end = () => (ends[n - 1] ??= Date.now());
      signal.addEventListener('abort', end);
      await later(REQUEST_MS, signal);
      const text = async () => {
        const body = await later(BODY_MS, signal, answers[n] ?? user.more(n));
        end();
        return body;
      };
      return { ok: true, status: 200, url, text, ...ways[n] };
    };
    DS[name].start(DS.stores.STORES['www.amazon.com']);
  }
  const gaps = () => starts.slice(1).map((start, i) => start - ends[i]);
  const requests = () => starts.length;

  test(`${name}: no request without a click`, async () => {
    open();
    await wait(10000);
    assert.equal(requests(), 0);
  });

  for (const [random, gap] of [
    [0, 1000],
    [0.999, 2998],
  ]) {
    test(`${name}: one request at a time, ${gap} ms apart, up to the limit`, async () => {
      open(random);
      press(user.button);
      await wait(user.most * 3400 + 5000);
      assert.equal(requests(), user.most);
      for (const ms of gaps()) assert.ok(ms >= gap && ms <= gap + 20, `${ms} ms`);
    });
  }

  const moments = {
    'during the second request': 300 + 1000 + 100,
    'while the second page is read': 300 + 1000 + 250,
    'in the pause': 300 + 500,
    'at the end of the pause': 300 + 980,
  };
  const acts = {
    Cancel: () => press('Cancel'),
    'switching off': () => turn(false),
    'switching off and on again': async () => {
      await turn(false);
      await turn(true);
    },
    'another search or list': user.showOther,
  };
  for (const [when, ms] of Object.entries(moments)) {
    for (const [what, act] of Object.entries(acts)) {
      test(`${name}: no request after ${what} ${when}`, async () => {
        open();
        press(user.button);
        await wait(ms);
        const before = requests();
        assert.equal(before, when.includes('second') ? 2 : 1);
        await act();
        await wait(10000);
        assert.equal(requests(), before);
        const added = globalThis.document.body.innerHTML.includes(id(3));
        assert.equal(added, false, 'the second page was added');
      });
    }
  }

  test(`${name}: no request after switching off just before a page is added`, async () => {
    open();
    press(user.button);
    await wait(250);
    // Saved, but not seen by this page before it adds the loaded one.
    await DS.settings.save({ enabled: false });
    await wait(10000);
    assert.equal(requests(), 1);
    assert.equal(strip(), null);
  });

  const captcha = /Amazon asked for a captcha check/;
  const signin = /Amazon asked you to sign in/;
  const site = 'https://www.amazon.com';
  for (const [what, html, says, way] of [
    ['a captcha', m.captchaPage(), captcha],
    ['a captcha that is an error', m.captchaPage(), captcha, { ok: false, status: 503 }],
    ['being sent to a captcha', undefined, captcha, { url: site + '/errors/validateCaptcha?a=1' }],
    ['a sign-in page', '<form name="signIn"></form>', signin],
    ['being sent to a sign-in page', undefined, signin, { url: site + '/ap/signin?a=1' }],
    ['an error', undefined, /could not be loaded/, { ok: false, status: 503 }],
  ]) {
    test(`${name}: no request after ${what}`, async () => {
      open();
      answers[2] = html;
      ways[2] = way;
      press(user.button);
      await wait(15000);
      assert.equal(requests(), 2);
      assert.match(note(), says);
    });
  }

  test(`${name}: a click right after Cancel waits until a second has passed`, async () => {
    open();
    press(user.button);
    await wait(100);
    press('Cancel');
    await wait(100);
    press(user.button);
    // Cancel works in that time too.
    await wait(500);
    assert.match(note(), /^Loading/);
    press('Cancel');
    await wait(10);
    assert.match(note(), /^Stopped\./);
    press(user.button);
    await wait(700);
    assert.equal(requests(), 2);
    assert.ok(gaps()[0] >= 1000 && gaps()[0] <= 1020, `${gaps()[0]} ms`);
    press('Cancel');
    await wait(10);
  });

  test(`${name}: a clock that was set back makes no click wait for more than a second`, async (t) => {
    open();
    press(user.button);
    await wait(100);
    press('Cancel');
    await wait(10);
    const { now } = Date;
    t.after(() => (Date.now = now));
    Date.now = () => now() - 3600000;
    press(user.button);
    await wait(1020);
    assert.equal(requests(), 2);
    press('Cancel');
    await wait(10);
  });

  test(`${name}: one line tells every step and the end, with focus on Cancel until then`, async () => {
    open();
    press(user.button);
    const line = strip().querySelector('.ds-scan-area [role="status"]');
    const cancel = globalThis.document.activeElement;
    assert.equal(cancel.textContent, 'Cancel');
    const seen = new Set();
    for (let i = 0; i < 20; i++) {
      await wait(100);
      seen.add(line.textContent);
      assert.equal(globalThis.document.activeElement === cancel, true);
    }
    assert.ok(seen.size > 1);
    cancel.click();
    await wait(10);
    assert.match(line.textContent, /^Stopped\./);
    assert.equal(line.isConnected, true);
    assert.equal(strip().querySelectorAll('.ds-scan-area [role="status"]').length, 1);
    assert.equal(globalThis.document.activeElement.textContent, user.button);
    assert.equal(globalThis.document.activeElement.hasAttribute('aria-busy'), false);
  });
}

const product = m.productPage({ price: 30, yearLow: 24.99 });
for (const [what, answer, status, again] of [
  ['a product page with one', { text: product }, 'found', 1],
  ['a product page without one', { text: m.productPage({ price: 30 }) }, 'none', 1],
  ['a captcha', { text: m.captchaPage() + product }, 'blocked', 2],
  ['a sign-in page', { text: '<form name="signIn"></form>' + product }, 'blocked', 2],
  ['an error', { text: product, ok: false }, 'error', 2],
  ['another page', { text: '<p>1-year low: $9.99</p>' }, 'error', 2],
]) {
  test(`1-year low from ${what}: ${status}, and ${again} request(s) for two looks`, async () => {
    setupDom();
    const DS = loadLib();
    let requests = 0;
    globalThis.fetch = async (url) => {
      requests += 1;
      return { ok: answer.ok ?? true, url, text: async () => answer.text };
    };
    const look = () =>
      DS.history.loadYearLow('/dp/B0TEST0001', DS.stores.STORES['www.amazon.com'], null);
    const [first, second] = await Promise.all([look(), look()]);
    assert.equal(first.status, status);
    assert.equal(first, second);
    assert.equal(requests, 1);
    assert.equal((await look()).status, status);
    assert.equal(requests, again);
  });
}
