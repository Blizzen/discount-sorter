// The user's choices, with first-run defaults. Loaded once, saved on every change.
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

  async function load() {
    try {
      current = sanitize(await DS.env.readSettings());
    } catch {
      current = { ...DEFAULTS };
    }
    return current;
  }

  function get() {
    return current;
  }

  async function save(partial) {
    current = sanitize({ ...current, ...partial });
    try {
      await DS.env.writeSettings(current);
    } catch {
      // Storage can be unavailable in private windows; the choice still applies to this page.
    }
    return current;
  }

  function onChange(callback) {
    listeners.add(callback);
  }

  function watch() {
    DS.env.onSettingsChanged((value) => {
      const next = sanitize(value);
      if (JSON.stringify(next) === JSON.stringify(current)) return;
      current = next;
      for (const cb of listeners) DS.safely(() => cb(current));
    });
  }

  DS.settings = { DEFAULTS, ORDERS, WISHLIST_ORDERS, sanitize, load, get, save, onChange, watch };
})(globalThis);
