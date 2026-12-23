'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupDom, loadLib } = require('../support/dom.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Made-up extension storage, shared by every tab of a test. As in a browser, calls take effect in
 * the order they are made, and answers and change events come later. failReads and failWrites say
 * how many of the next calls fail, hangReads and hangWrites how many are never answered.
 */
function fakeExtension(settings) {
  const listeners = [];
  const store = {
    data: settings ? { settings } : {},
    writes: [],
    failReads: 0,
    failWrites: 0,
    hangReads: 0,
    hangWrites: 0,
    readMs: 0,
    writeMs: 0,
    /** A change made somewhere else, such as the pop-up or another device. */
    change(value, area = 'sync', key = 'settings') {
      if (area === 'sync') store.data[key] = value;
      setTimeout(() => {
        for (const cb of listeners) cb({ [key]: { newValue: structuredClone(value) } }, area);
      }, 3);
    },
  };
  store.api = {
    storage: {
      sync: {
        async get(key) {
          if (store.failReads > 0) {
            store.failReads -= 1;
            throw new Error('storage busy');
          }
          const got = key in store.data ? { [key]: structuredClone(store.data[key]) } : {};
          if (store.hangReads > 0) {
            store.hangReads -= 1;
            await new Promise(() => {});
          }
          await wait(store.readMs);
          return got;
        },
        async set(items) {
          const { settings: value } = structuredClone(items);
          if (store.failWrites > 0) {
            store.failWrites -= 1;
            throw new Error('too many writes');
          }
          if (store.hangWrites > 0) {
            store.hangWrites -= 1;
            await new Promise(() => {});
          }
          store.writes.push(value);
          store.change(value);
          await wait(store.writeMs);
        },
      },
      onChanged: { addListener: (cb) => listeners.push(cb) },
    },
  };
  return store;
}

/** Made-up script manager storage: text values and no change events. */
function fakeGM(text) {
  const store = { text };
  store.api = {
    getValue: async (key, fallback) => (store.text === undefined ? fallback : store.text),
    setValue: async (key, value) => {
      store.text = value;
    },
  };
  return store;
}

function useExtension(settings) {
  const store = fakeExtension(settings);
  globalThis.browser = store.api;
  return store;
}

function useGM(text) {
  const store = fakeGM(text);
  globalThis.GM = store.api;
  return store;
}

/** A tab: its own copy of the scripts, started as main.js does. applied lists what it was told. */
async function openTab() {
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

beforeEach(() => setupDom());

afterEach(() => {
  delete globalThis.browser;
  delete globalThis.chrome;
  delete globalThis.GM;
});

test('a save keeps settings and values only a newer version knows', async () => {
  const store = useExtension({ order: 'somethingNew', newerSetting: { a: 1 }, tipSeen: true });
  const { settings } = await openTab();
  assert.equal(settings.get().order, 'amazon');
  await settings.save({ compact: true });
  assert.deepEqual(store.data.settings, {
    order: 'somethingNew',
    newerSetting: { a: 1 },
    tipSeen: true,
    compact: true,
  });
  await settings.save({ order: 'amazon' });
  assert.equal(store.data.settings.order, 'amazon', 'changed here, so it is replaced');
});

test('userscript: a tab opened earlier does not undo what another tab chose', async () => {
  const store = useGM();
  const first = await openTab();
  const second = await openTab();
  await first.settings.save({ order: 'pct', tipSeen: true });
  await second.settings.save({ moreOpen: true });
  assert.deepEqual(JSON.parse(store.text), { order: 'pct', tipSeen: true, moreOpen: true });
  assert.equal(second.settings.get().order, 'pct');
  assert.equal(second.applied.length, 1, 'the page is told about the choice from the other tab');
});

test('a failed read at startup does not replace stored choices with defaults', async () => {
  const store = useExtension({ order: 'saved', minPct: 30, tipSeen: true });
  store.failReads = 1;
  const { settings, applied } = await openTab();
  assert.deepEqual(settings.get(), settings.DEFAULTS);
  const result = await settings.save({ moreOpen: true });
  assert.deepEqual(store.data.settings, {
    order: 'saved',
    minPct: 30,
    tipSeen: true,
    moreOpen: true,
  });
  assert.equal(result.order, 'saved');
  assert.deepEqual(applied, [result], 'the page gets the stored choices once they can be read');
});

test("a page's own writes are not applied to it again", async () => {
  const store = useExtension();
  const { settings, applied } = await openTab();
  await settings.save({ order: 'pct' });
  await settings.save({ order: 'price' });
  await wait(20);
  assert.equal(store.writes.length, 2);
  assert.deepEqual(applied, []);
  assert.equal(settings.get().order, 'price');
});

test('nothing is written while the stored settings cannot be read', async () => {
  const store = useExtension({ order: 'saved' });
  store.failReads = 2;
  const { settings } = await openTab();
  const result = await settings.save({ minPct: 20 });
  assert.equal(result.minPct, 20);
  assert.deepEqual(store.writes, []);
  await settings.save({ dim: true });
  assert.deepEqual(store.data.settings, { order: 'saved', minPct: 20, dim: true });
});

test('a choice whose write failed is written with the next save', async () => {
  const store = useExtension();
  const { settings } = await openTab();
  store.failWrites = 1;
  assert.equal((await settings.save({ minPct: 20 })).minPct, 20);
  assert.deepEqual(store.data, {});
  await settings.save({ dim: true });
  assert.deepEqual(store.data.settings, { minPct: 20, dim: true });
});

test('a save shows in get() right away', async () => {
  useExtension({ minPct: 10 });
  const { settings } = await openTab();
  const saving = settings.save({ minPct: 200, unknown: 1 });
  assert.equal(settings.get().minPct, 95);
  assert.equal(await saving, settings.get());
  assert.ok(!('unknown' in settings.get()));
});

test('a save is written in the same tick, as the pop-up can close right after', async () => {
  const store = useExtension({ order: 'pct', newerSetting: 1 });
  const { settings } = await openTab();
  settings.save({ dim: true });
  assert.deepEqual(store.data.settings, { order: 'pct', newerSetting: 1, dim: true });
  settings.save({ compact: true });
  assert.deepEqual(store.data.settings, {
    order: 'pct',
    newerSetting: 1,
    dim: true,
    compact: true,
  });
});

test('a choice taken back while it is being written ends as chosen last', async () => {
  const store = useExtension({ order: 'amazon' });
  const { settings, applied } = await openTab();
  store.writeMs = 10;
  await Promise.all([settings.save({ order: 'pct' }), settings.save({ order: 'amazon' })]);
  await wait(20);
  assert.deepEqual(store.data.settings, { order: 'amazon' });
  assert.equal(settings.get().order, 'amazon');
  assert.deepEqual(applied, []);
});

test('choosing what is already on its way does not hold on to that choice', async () => {
  const store = useExtension({ order: 'pct' });
  const { settings } = await openTab();
  store.writeMs = 10;
  await Promise.all([settings.save({ dim: true }), settings.save({ order: 'pct' })]);
  await wait(20);
  store.change({ order: 'price', dim: true });
  await wait(10);
  assert.equal(settings.get().order, 'price');
});

test('an older read that comes back late does not undo a choice made here', async () => {
  const store = useExtension({ order: 'amazon' });
  const { settings, applied } = await openTab();
  store.readMs = 20;
  store.change({ order: 'amazon', dim: true });
  await wait(10);
  await settings.save({ order: 'pct' });
  await settings.save({ minPct: 20 });
  store.readMs = 0;
  await wait(60);
  await settings.save({ compact: true });
  assert.equal(store.data.settings.order, 'pct');
  assert.equal(store.data.settings.minPct, 20);
  assert.equal(settings.get().order, 'pct');
  assert.ok(applied.every((s) => s.order === 'pct' && s.minPct === 20));
});

test('a storage call that is never answered does not hold up later ones', async () => {
  const store = useExtension();
  const { settings } = await openTab();
  store.hangWrites = 1;
  settings.save({ dim: true });
  await settings.save({ minPct: 40 });
  assert.deepEqual(store.data.settings, { dim: true, minPct: 40 });
  store.hangReads = 1;
  store.change({ dim: true, minPct: 40, order: 'pct' });
  await wait(10);
  store.change({ dim: true, minPct: 40, order: 'price' });
  await wait(10);
  assert.equal(settings.get().order, 'price');
  await settings.save({ compact: true });
  assert.deepEqual(store.data.settings, {
    dim: true,
    minPct: 40,
    order: 'price',
    compact: true,
  });
});

test('after Back or Forward the tab catches up and writes what was not confirmed', async () => {
  const store = useExtension({ order: 'pct' });
  const { settings } = await openTab();
  store.hangWrites = 1;
  settings.save({ dim: true });
  await wait(5);
  store.data.settings = { order: 'price' }; // The page got no event for this one.
  showAgain();
  await wait(10);
  assert.deepEqual(store.data.settings, { order: 'price', dim: true });
  assert.equal(settings.get().order, 'price');
  store.change({ ...store.data.settings, enabled: false });
  await wait(10);
  assert.equal(settings.get().enabled, false);
});

test('a save that changes nothing is not written', async () => {
  const store = useExtension({ order: 'pct' });
  const { settings } = await openTab();
  await settings.save({ order: 'pct' });
  assert.equal(store.writes.length, 0);
  await Promise.all([settings.save({ minPct: 20 }), settings.save({ minPct: 20 })]);
  assert.equal(store.writes.length, 1);
});

test('a refused choice stays, unless the same setting is changed elsewhere later', async () => {
  const store = useExtension();
  const { settings, applied } = await openTab();
  store.failWrites = 1;
  await settings.save({ minPct: 20, compact: true });
  store.change({ order: 'pct', minPct: 50, newerSetting: 1 });
  await wait(20);
  assert.equal(applied.length, 1);
  assert.equal(applied[0], settings.get());
  assert.equal(applied[0].order, 'pct');
  assert.equal(applied[0].minPct, 50);
  assert.equal(applied[0].compact, true);
  await settings.save({ dim: true });
  assert.deepEqual(store.data.settings, {
    order: 'pct',
    minPct: 50,
    newerSetting: 1,
    compact: true,
    dim: true,
  });
});

test('a change is applied even when storage cannot be read again', async () => {
  const store = useExtension();
  const { settings } = await openTab();
  store.failReads = 1;
  store.change({ order: 'pct' });
  await wait(10);
  assert.equal(settings.get().order, 'pct');
});

test('a reset sets every known setting and keeps unknown ones', async () => {
  const store = useExtension({ order: 'somethingNew', minPct: 30, newerSetting: 1 });
  const { settings } = await openTab();
  await settings.save({ ...settings.DEFAULTS });
  assert.deepEqual(store.data.settings, { ...settings.DEFAULTS, newerSetting: 1 });
});

test('extension storage: reads, writes and reports changes to the settings only', async () => {
  const store = fakeExtension();
  globalThis.chrome = store.api;
  const { env } = loadLib();
  assert.deepEqual(await env.readSettings(), {});
  await env.writeSettings({ order: 'pct' });
  assert.deepEqual(store.data, { settings: { order: 'pct' } });
  assert.deepEqual(await env.readSettings(), { order: 'pct' });
  await wait(10);

  const seen = [];
  assert.equal(
    env.onSettingsChanged((value) => seen.push(value)),
    true,
  );
  store.change({ order: 'price' }, 'local');
  store.change(1, 'sync', 'other');
  await wait(10);
  assert.deepEqual(seen, []);
  store.change({ order: 'price' });
  await wait(10);
  assert.deepEqual(seen, [{ order: 'price' }]);

  store.failReads = 1;
  await assert.rejects(env.readSettings());
  store.failWrites = 1;
  await assert.rejects(env.writeSettings({}));
});

test('userscript storage: keeps the settings as JSON text', async () => {
  const store = useGM();
  const { env } = loadLib();
  assert.deepEqual(await env.readSettings(), {});
  await env.writeSettings({ order: 'pct' });
  assert.equal(store.text, '{"order":"pct"}');
  assert.deepEqual(await env.readSettings(), { order: 'pct' });
  assert.equal(
    env.onSettingsChanged(() => {}),
    false,
    'there are no change events here',
  );
});

for (const text of ['{"order":"pct"', '', 'undefined', '"text"', '[1]', 'null']) {
  test(`userscript storage: starts again after damaged text ${JSON.stringify(text)}`, async () => {
    const store = useGM(text);
    const { settings } = await openTab();
    await settings.save({ dim: true });
    assert.equal(store.text, '{"dim":true}');
  });
}

test('extension storage: a stored text or list counts as no settings', async () => {
  for (const value of ['text', [1, 2]]) {
    const store = useExtension(value);
    const { settings } = await openTab();
    await settings.save({ dim: true });
    assert.deepEqual(store.data.settings, { dim: true });
  }
});

test('a tab that lost its storage, as after an update, keeps its settings', async () => {
  useExtension({ order: 'pct' });
  const { settings, applied } = await openTab();
  delete globalThis.browser;
  const result = await settings.save({ dim: true });
  assert.equal(result.order, 'pct');
  assert.equal(result.dim, true);
  assert.deepEqual(applied, []);
});
