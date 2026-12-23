'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { stopClock } = require('../support/clock.js');
const { setupDom, loadLib } = require('../support/dom.js');

const wait = stopClock();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const never = new Promise(() => {});

/**
 * Made-up extension storage, shared by every page of a test. As in a browser, calls take effect
 * in the order they are made, and change events come a little later. onRead and onWrite run before
 * the answer: they can delay it, refuse the call by throwing, or never answer.
 */
function useExtension(data = {}, name = 'browser') {
  const listeners = [];
  const store = {
    data,
    writes: [],
    onRead: null,
    onWrite: null,
    /** A change made elsewhere: another page, the pop-up or another device. */
    change(items, area = 'sync') {
      if (area === 'sync') Object.assign(store.data, structuredClone(items));
      const changes = {};
      for (const key of Object.keys(items)) changes[key] = { newValue: items[key] };
      setTimeout(() => listeners.forEach((cb) => cb(changes, area)), 5);
    },
  };
  const get = async (keys) => {
    const found = [keys]
      .flat()
      .filter((key) => key in store.data)
      .map((key) => [key, store.data[key]]);
    const answer = structuredClone(Object.fromEntries(found));
    if (store.onRead) await store.onRead();
    return answer;
  };
  const set = async (items) => {
    const refuse = store.onWrite && store.onWrite();
    store.writes.push({ ...items });
    store.change(items);
    await refuse;
  };
  globalThis[name] = {
    storage: { sync: { get, set }, onChanged: { addListener: (cb) => listeners.push(cb) } },
  };
  return store;
}

/** Made-up script manager storage. It has no change events. */
function useGM(data = {}) {
  globalThis.GM = {
    getValue: async (key, fallback) => (key in data ? data[key] : fallback),
    setValue: async (key, value) => {
      data[key] = value;
    },
  };
  return data;
}

/** A page: its own copy of the scripts, started as main.js does. applied lists what it was told. */
async function openPage() {
  const { settings, env } = loadLib();
  await settings.load();
  settings.watch();
  const applied = [];
  settings.onChange((s) => applied.push(s));
  return { settings, env, applied };
}

/** The page is shown again after Back or Forward. */
function showAgain() {
  const event = new globalThis.window.Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: true });
  globalThis.window.dispatchEvent(event);
}

const refuse = () => {
  throw new Error('too many writes');
};

beforeEach(() => setupDom());

afterEach(() => {
  delete globalThis.browser;
  delete globalThis.chrome;
  delete globalThis.GM;
});

// Reading, and the settings from 1.0

test('settings stored by 1.0 stay in force, and its object is not changed', async () => {
  const old = { order: 'pct', minPct: 30, tipSeen: true };
  const store = useExtension({ settings: { ...old } });
  const { settings } = await openPage();
  assert.deepEqual(settings.get(), { ...settings.DEFAULTS, ...old });
  await settings.save({ minPct: 20 });
  assert.deepEqual(store.data, { settings: old, minPct: 20 });

  const next = await openPage();
  assert.deepEqual(next.settings.get(), { ...settings.DEFAULTS, ...old, minPct: 20 });
});

test('userscript: settings stored by 1.0 as text stay in force', async () => {
  const text = '{"order":"pct","minPct":30}';
  const data = useGM({ settings: text });
  const { settings } = await openPage();
  assert.equal(settings.get().order, 'pct');
  await settings.save({ minPct: 20 });
  assert.deepEqual(data, { settings: text, minPct: 20 });
  const next = await openPage();
  assert.equal(next.settings.get().order, 'pct');
  assert.equal(next.settings.get().minPct, 20);
});

test('damaged settings from 1.0 count as none, and saving still works', async () => {
  for (const value of ['{"order":"pct"', '', 'undefined', '"text"', '[1]', 'null', null, [1], 7]) {
    const data = useGM({ settings: value });
    const { settings } = await openPage();
    assert.deepEqual(settings.get(), settings.DEFAULTS);
    assert.equal(await settings.save({ dim: true }), true);
    assert.deepEqual(data, { settings: value, dim: true });
  }
});

test('a reset gives the first-run settings, also on top of settings from 1.0', async () => {
  const store = useExtension({ settings: { order: 'pct', minPct: 30 }, dim: true, newer: 1 });
  const { settings } = await openPage();
  await settings.save({ ...settings.DEFAULTS });
  assert.equal(store.writes.length, 1);
  assert.equal(store.data.newer, 1);
  const next = await openPage();
  assert.deepEqual(next.settings.get(), settings.DEFAULTS);
});

test('a change made by 1.0 on another device arrives, except for settings chosen since', async () => {
  const store = useExtension({ settings: { order: 'pct' } });
  const { settings } = await openPage();
  await settings.save({ minPct: 20 });
  store.change({ settings: { order: 'price', minPct: 50 } });
  await wait(20);
  assert.equal(settings.get().order, 'price');
  assert.equal(settings.get().minPct, 20);
});

test('a value only a newer version knows shows as the default and is kept', async () => {
  const store = useExtension({ order: 'somethingNew', newer: { a: 1 } });
  const { settings } = await openPage();
  assert.equal(settings.get().order, 'amazon');
  await settings.save({ compact: true });
  assert.deepEqual(store.data, { order: 'somethingNew', newer: { a: 1 }, compact: true });
  await settings.save({ order: 'amazon' });
  assert.equal(store.data.order, 'amazon');
});

// Saving

test('a save reaches storage in the same tick, with only what was chosen, cleaned', async () => {
  const store = useExtension({ order: 'pct' });
  const { settings } = await openPage();
  const saving = settings.save({ minPct: 200, unknown: 1 });
  assert.equal(settings.get().minPct, 95);
  assert.deepEqual(store.writes, [{ minPct: 95 }]);
  assert.equal(await saving, true);
});

test('a page opened earlier does not undo what another page chose', async () => {
  for (const use of [useExtension, useGM]) {
    const data = {};
    use(data);
    const first = await openPage();
    const second = await openPage();
    await first.settings.save({ order: 'pct', tipSeen: true });
    await second.settings.save({ moreOpen: true });
    await wait(20);
    assert.deepEqual(data, { order: 'pct', tipSeen: true, moreOpen: true });
    assert.equal(second.settings.get().order, 'pct');
    assert.equal(second.applied.length, 1);
    delete globalThis.browser;
  }
});

test('a failed read at startup does not replace stored choices with defaults', async () => {
  const store = useExtension({ order: 'saved', settings: { minPct: 30 } });
  store.onRead = refuse;
  const { settings, applied } = await openPage();
  assert.deepEqual(settings.get(), settings.DEFAULTS);
  store.onRead = null;
  await settings.save({ moreOpen: true });
  await wait(20);
  assert.deepEqual(store.data, { order: 'saved', settings: { minPct: 30 }, moreOpen: true });
  assert.equal(settings.get().order, 'saved');
  assert.equal(settings.get().minPct, 30);
  assert.equal(applied.length, 1);
});

test('a refused choice stays on the page, is not sent again and gives way to a later one', async () => {
  const store = useExtension({ minPct: 10 });
  const { settings, applied } = await openPage();
  store.onWrite = refuse;
  assert.equal(await settings.save({ minPct: 80 }), false);
  store.onWrite = null;
  await settings.save({ dim: true });
  await wait(20);
  assert.equal(settings.get().minPct, 80);
  assert.deepEqual(applied, []);
  assert.deepEqual(store.data, { minPct: 10, dim: true });
  store.change({ order: 'pct' });
  await wait(20);
  assert.equal(settings.get().minPct, 80, 'another setting changed, not this one');
  store.change({ minPct: 20 });
  await wait(20);
  assert.equal(settings.get().minPct, 20);
});

test('a page that lost its storage, as after an update, keeps its settings', async () => {
  useExtension({ order: 'pct' });
  const { settings, applied } = await openPage();
  delete globalThis.browser;
  assert.equal(await settings.save({ dim: true }), false);
  await wait(20);
  assert.equal(settings.get().order, 'pct');
  assert.equal(settings.get().dim, true);
  assert.deepEqual(applied, []);
});

// Changes from elsewhere

test("a page's own writes are not applied to it again", async () => {
  const store = useExtension();
  const { settings, applied } = await openPage();
  settings.save({ order: 'pct' });
  await wait(10);
  store.onWrite = () => sleep(30);
  settings.save({ order: 'price' });
  settings.save({ order: 'saved' });
  await wait(100);
  assert.equal(store.writes.length, 3);
  assert.equal(settings.get().order, 'saved');
  assert.deepEqual(applied, []);
});

test('a choice on its way stays on the page, and what storage holds in the end counts', async () => {
  const store = useExtension();
  const { settings, applied } = await openPage();
  store.onWrite = () => sleep(50);
  settings.save({ order: 'pct' });
  store.change({ order: 'price', dim: true });
  await wait(30);
  assert.equal(settings.get().order, 'pct');
  assert.equal(settings.get().dim, true);
  await wait(50);
  assert.equal(settings.get().order, 'price');
  assert.equal(applied.length, 2);
});

test('a change between the first read and the start of watching is not missed', async () => {
  const store = useExtension({ order: 'pct' });
  const { settings } = loadLib();
  await settings.load();
  store.data.order = 'price'; // Nobody listens yet, so there is no event for it.
  settings.watch();
  await wait(20);
  assert.equal(settings.get().order, 'price');
});

test('a late answer to an older read does not replace a newer one', async () => {
  const store = useExtension();
  const { settings, applied } = await openPage();
  store.onRead = () => sleep(100);
  store.change({ order: 'pct' });
  await wait(10);
  store.onRead = null;
  store.change({ order: 'price' });
  await wait(10);
  await settings.save({ minPct: 20 });
  await wait(200);
  assert.equal(settings.get().order, 'price');
  assert.equal(settings.get().minPct, 20);
  assert.equal(applied.length, 1);
});

test('a storage call that is never answered holds nothing up', async () => {
  const store = useExtension();
  const { settings } = await openPage();
  store.onWrite = () => never;
  settings.save({ dim: true });
  store.onWrite = null;
  assert.equal(await settings.save({ minPct: 40 }), true);
  store.onRead = () => never;
  store.change({ order: 'pct' });
  await wait(20);
  store.onRead = null;
  store.change({ order: 'price' });
  await wait(20);
  assert.equal(settings.get().order, 'price');
  assert.deepEqual(store.data, { dim: true, minPct: 40, order: 'price' });
});

test('after Back or Forward the page shows what storage holds', async () => {
  const store = useExtension({ dim: false });
  const { settings } = await openPage();
  store.onWrite = () => never;
  settings.save({ dim: true });
  store.onWrite = null;
  await wait(20);
  Object.assign(store.data, { dim: false, order: 'price' }); // The page got no event for these.
  showAgain();
  await wait(20);
  assert.equal(settings.get().dim, false);
  assert.equal(settings.get().order, 'price');
  await settings.save({ minPct: 20 });
  store.change({ enabled: false, dim: true });
  await wait(20);
  assert.equal(settings.get().enabled, false);
  assert.equal(settings.get().dim, true);
  assert.equal(store.data.minPct, 20);
});

// The storage of each browser

test('Chrome: changes in other storage areas are not reported', async () => {
  const store = useExtension({}, 'chrome');
  const { env } = loadLib();
  await env.writeSettings({ order: 'pct' });
  assert.deepEqual(await env.readSettings(['order', 'dim']), { order: 'pct' });
  await wait(10);
  let calls = 0;
  env.onSettingsChanged(() => (calls += 1));
  store.change({ order: 'price' }, 'local');
  await wait(10);
  assert.equal(calls, 0);
  store.change({ order: 'price' });
  await wait(10);
  assert.equal(calls, 1);
});

// Everything at once

test('random: every page ends with what storage holds, and nobody else changed it', async () => {
  let seed = 7;
  const random = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >>> 8) % n;
  };
  const VALUES = {
    order: ['amazon', 'pct', 'saved', 'price'],
    minPct: [0, 10, 20, 30],
    dim: [false, true],
    compact: [false, true],
  };
  const names = Object.keys(VALUES);
  const pick = () => {
    const name = names[random(names.length)];
    return { [name]: VALUES[name][random(VALUES[name].length)] };
  };
  let refusals = 0;
  for (let run = 0; run < 150; run += 1) {
    const old = { order: 'pct' };
    const store = useExtension({ settings: { ...old } });
    store.onRead = () => sleep(random(40));
    store.onWrite = () => (random(5) ? sleep(random(40)) : refuse());
    const pages = [];
    for (let i = 0; i < 3; i += 1) {
      const opening = openPage();
      await wait(50);
      pages.push({ ...(await opening), refused: {} });
    }
    const expected = {}; // the own values that storage should hold
    for (let i = 0; i < 20; i += 1) {
      if (random(5) === 0) {
        store.change({ settings: Object.assign(old, pick()) });
      } else {
        const page = pages[random(pages.length)];
        const choice = pick();
        const [name] = Object.keys(choice);
        const before = store.writes.length;
        page.settings.save(choice);
        assert.equal(page.settings.get()[name], choice[name]);
        if (store.writes.length > before) {
          Object.assign(expected, choice);
          delete page.refused[name];
        } else {
          refusals += 1;
          Object.assign(page.refused, choice);
        }
      }
      if (random(2)) await wait(random(40));
    }
    await wait(150);
    assert.deepEqual(store.data, { ...expected, settings: old }, `run ${run}`);
    for (const page of pages) {
      const now = page.settings.get();
      const should = { ...page.settings.DEFAULTS, ...old, ...expected };
      // A refused choice stays on its page until that setting changes.
      for (const name of Object.keys(page.refused)) {
        if (now[name] === page.refused[name]) should[name] = now[name];
      }
      assert.deepEqual(now, should, `run ${run}`);
    }
  }
  assert.ok(refusals > 100);
});
