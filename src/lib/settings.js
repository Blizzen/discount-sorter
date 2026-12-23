// The user's choices, with first-run defaults. Every setting is stored under its own name, so a
// save writes only what was chosen and cannot undo a choice made in another tab or on another
// device, or a setting that only a newer version knows.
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
    s.minSaved = clampNumber(r.minSaved, 0, 1e9, 0); // 100,000 dong is only a few dollars
    return s;
  }

  let current = { ...DEFAULTS };
  /** What storage held last, as this version understands it. */
  let held = {};
  /** Choices on their way to storage, by name, with the save each belongs to. */
  const sending = new Map();
  let reads = 0;
  const listeners = new Set();

  /** Reads storage and applies what changed there. Choices on their way stay as they are. */
  async function read() {
    const number = ++reads;
    let stored;
    try {
      stored = sanitize(await DS.env.readSettings(Object.keys(DEFAULTS)));
    } catch {
      return;
    }
    // Only the newest read counts. The answer to an older one can come later.
    if (number !== reads) return;
    const next = { ...current };
    for (const key of Object.keys(DEFAULTS)) {
      if (sending.has(key) || stored[key] === held[key]) continue;
      held[key] = next[key] = stored[key];
    }
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    for (const cb of listeners) DS.safely(() => cb(current));
  }

  async function load() {
    await read();
    return current;
  }

  function get() {
    return current;
  }

  /**
   * Applies the choices to this page and sends them to storage, both at once: the pop-up can
   * close right after. Resolves with whether storage took them. If not, they stay on this page
   * until they are changed elsewhere.
   */
  async function save(partial) {
    current = sanitize({ ...current, ...partial });
    const choices = {};
    for (const key of Object.keys(partial)) {
      if (!Object.hasOwn(DEFAULTS, key)) continue;
      choices[key] = current[key];
      sending.set(key, choices);
    }
    let taken = true;
    try {
      await DS.env.writeSettings(choices);
    } catch {
      taken = false;
    }
    for (const key of Object.keys(choices)) {
      // Not there: a newer save of this setting was answered first.
      if (!sending.has(key)) continue;
      if (taken) held[key] = choices[key];
      if (sending.get(key) === choices) sending.delete(key);
    }
    // A change from elsewhere can have come in meanwhile.
    read();
    return taken;
  }

  function onChange(callback) {
    listeners.add(callback);
  }

  function watch() {
    DS.env.onSettingsChanged(read);
    // A page kept for Back and Forward gets no events, and Firefox never answers its storage calls.
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      sending.clear();
      held = {};
      read();
    });
    // A change between the first read and now brought no event.
    read();
  }

  DS.settings = { DEFAULTS, ORDERS, WISHLIST_ORDERS, sanitize, load, get, save, onChange, watch };
})(globalThis);
