// The user's choices, with first-run defaults. Other tabs, the pop-up, other devices and newer
// versions change the stored settings too, so a save only touches the keys it was given.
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
  /** Choices made here that are not in storage yet. */
  const unsaved = {};
  const listeners = new Set();
  let queue = Promise.resolve();

  /** Runs storage work one at a time. Storage can be unavailable, for example in private windows. */
  function enqueue(work) {
    queue = queue.then(work).catch(() => {});
    return queue;
  }

  /** Takes over what is stored, with the unsaved choices on top, and tells the page if it differs. */
  async function refresh() {
    const stored = await DS.env.readSettings();
    const next = sanitize({ ...stored, ...unsaved });
    if (JSON.stringify(next) !== JSON.stringify(current)) {
      current = next;
      for (const cb of listeners) DS.safely(() => cb(current));
    }
    return stored;
  }

  /** Writes the unsaved choices. If reading or writing fails they wait for the next save. */
  async function write() {
    const stored = await refresh();
    const batch = { ...unsaved };
    const keys = Object.keys(batch);
    if (keys.some((key) => stored[key] !== batch[key])) {
      await DS.env.writeSettings({ ...stored, ...batch });
    }
    // A choice made during the write stays for the next one.
    for (const key of keys) if (unsaved[key] === batch[key]) delete unsaved[key];
  }

  async function load() {
    await enqueue(refresh);
    return current;
  }

  function get() {
    return current;
  }

  async function save(partial) {
    current = sanitize({ ...current, ...partial });
    for (const key of Object.keys({ ...partial })) {
      if (Object.hasOwn(DEFAULTS, key)) unsaved[key] = current[key];
    }
    await enqueue(write);
    return current;
  }

  function onChange(callback) {
    listeners.add(callback);
  }

  /** Reads storage again on every change, so a late event about an older write does nothing. */
  function watch() {
    DS.env.onSettingsChanged(() => enqueue(refresh));
  }

  DS.settings = { DEFAULTS, ORDERS, WISHLIST_ORDERS, sanitize, load, get, save, onChange, watch };
})(globalThis);
