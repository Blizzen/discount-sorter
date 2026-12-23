// The user's choices, with first-run defaults. Other tabs, the pop-up, other devices and newer
// versions change the stored settings too, so a save puts only the choices made here on top of
// what is stored. A browser can leave a storage call unanswered, so no call waits for another.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  const ORDERS = ['amazon', 'pct', 'saved', 'price'];
  const WISHLIST_ORDERS = ['list', 'dropPct', 'dropSaved', 'pct'];

  const DEFAULTS = Object.freeze({
    enabled: true,
    compact: false,
    order: 'amazon',
    minPct: 0,
    minSaved: 0,
    hideSponsored: true,
    couponsOnly: false,
    dealsOnly: false,
    dim: false,
    collapsed: false,
    moreOpen: false,
    tipSeen: false,
    wishlistOrder: 'list',
    wishlistDiscountedOnly: false,
  });

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  /** Keeps only known keys with values of the right type. */
  function sanitize(raw) {
    const s = { ...DEFAULTS };
    const r = raw && typeof raw === 'object' ? raw : {};
    for (const key of Object.keys(DEFAULTS)) {
      if (typeof DEFAULTS[key] === 'boolean' && typeof r[key] === 'boolean') s[key] = r[key];
    }
    if (ORDERS.includes(r.order)) s.order = r.order;
    if (WISHLIST_ORDERS.includes(r.wishlistOrder)) s.wishlistOrder = r.wishlistOrder;
    s.minPct = Math.round(clampNumber(r.minPct, 0, 95, 0));
    s.minSaved = clampNumber(r.minSaved, 0, 100000, 0);
    return s;
  }

  let current = { ...DEFAULTS };
  const listeners = new Set();

  /** What storage held last. It can be relied on once read, while change events keep it so. */
  let stored = {};
  let known = false;
  let watching = false;
  /** Choices made here that storage has not confirmed. */
  const unsaved = {};
  /** For unsaved choices that were refused: what storage held for them at that time. */
  const refused = {};
  /** What the newest write holds, until it is answered. */
  let sending = null;
  // Calls are numbered, so a late answer cannot replace a newer one.
  let reads = 0;
  let lastRead = 0;
  let writes = 0;
  let lastWrite = 0;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function forget(key) {
    delete unsaved[key];
    delete refused[key];
  }

  function markRefused() {
    known = false;
    for (const key of Object.keys(unsaved)) if (!(key in refused)) refused[key] = stored[key];
  }

  /** Reads storage and tells the page if that changes a setting. Fails only without a fallback. */
  async function read(fallback) {
    const number = ++reads;
    const before = lastWrite;
    let value;
    try {
      value = await DS.env.readSettings();
    } catch (err) {
      if (!fallback) throw err;
      value = fallback;
    }
    // Written meanwhile, so this can be the value from before.
    if (lastWrite !== before) return read(fallback);
    if (number < lastRead) return;
    lastRead = number;
    stored = value;
    known = true;
    // Changed elsewhere after our choice was refused: the later choice wins.
    for (const key of Object.keys(refused)) if (!same(stored[key], refused[key])) forget(key);
    const next = sanitize({ ...stored, ...unsaved });
    if (same(next, current)) return;
    current = next;
    for (const cb of listeners) DS.safely(() => cb(current));
  }

  /** Writes the unsaved choices, unless storage has them or is about to. */
  async function write() {
    const batch = { ...unsaved };
    const next = { ...stored, ...batch };
    if (same(next, sending || stored)) {
      if (!sending) Object.keys(batch).forEach(forget);
      return;
    }
    const number = ++writes;
    sending = next;
    try {
      await DS.env.writeSettings(next);
    } catch {
      // An older write does not matter: a newer one holds its choices too.
      if (number === writes) {
        sending = null;
        markRefused();
      }
      return;
    }
    const newest = number === writes;
    if (newest) sending = null;
    if (number < lastWrite) return;
    lastWrite = number;
    stored = { ...stored, ...batch };
    for (const key of Object.keys(unsaved)) {
      if (newest && unsaved[key] === next[key]) forget(key);
      else if (key in refused) refused[key] = next[key];
    }
  }

  /** Writes at once if it can: the page or pop-up may close right after the choice. */
  async function sync() {
    try {
      if (!known || !watching) await read();
      await write();
    } catch {
      // Storage cannot be read, so it is left alone. The choices wait for the next save.
    }
    return current;
  }

  async function load() {
    await read().catch(() => {});
    return current;
  }

  function get() {
    return current;
  }

  function save(partial) {
    current = sanitize({ ...current, ...partial });
    for (const key of Object.keys({ ...partial })) {
      if (!Object.hasOwn(DEFAULTS, key)) continue;
      unsaved[key] = current[key];
      delete refused[key];
    }
    return sync();
  }

  function onChange(callback) {
    listeners.add(callback);
  }

  function watch() {
    // Storage is read again, because the event can be a late one about an older write.
    watching = DS.env.onSettingsChanged(read);
    // While a page is kept for Back and Forward it gets no events, and Firefox never answers its
    // storage calls.
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      if (known) markRefused();
      sending = null;
      sync();
    });
  }

  DS.settings = { DEFAULTS, ORDERS, WISHLIST_ORDERS, sanitize, load, get, save, onChange, watch };
})(globalThis);
