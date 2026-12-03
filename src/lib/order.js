// Ordering and filtering of results. Works on the numbers from DS.price.analyze.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  function filtersActive(s) {
    return s.minPct > 0 || s.minSaved > 0 || s.couponsOnly || s.dealsOnly;
  }

  /** 'sponsored', 'filtered' or null for an item that stays. */
  function verdict(d, s) {
    if (s.hideSponsored && d.sponsored) return 'sponsored';
    if (!filtersActive(s)) return null;
    if (!d.readable) return 'filtered';
    if (s.minPct > 0 && d.total < s.minPct) return 'filtered';
    if (s.minSaved > 0 && d.saved < s.minSaved) return 'filtered';
    if (s.couponsOnly && d.couponPrice == null) return 'filtered';
    if (s.dealsOnly && !d.deal) return 'filtered';
    return null;
  }

  const KEYS = {
    pct: (d) => -d.total,
    saved: (d) => -d.saved,
    price: (d) => d.finalPrice,
  };

  /**
   * Sorts items of the form { data, index } for the chosen order. Items without a price go
   * last; ties keep Amazon's order.
   */
  function sortItems(items, order) {
    const key = KEYS[order];
    return [...items].sort((a, b) => {
      if (key) {
        const ra = a.data && a.data.readable;
        const rb = b.data && b.data.readable;
        if (ra !== rb) return ra ? -1 : 1;
        if (ra && rb) {
          const diff = key(a.data) - key(b.data);
          if (diff) return diff;
        }
      }
      return a.index - b.index;
    });
  }

  /** Counts for the status line. */
  function summarize(items, s) {
    let total = 0;
    let sponsored = 0;
    let filtered = 0;
    let best = 0;
    let readable = 0;
    for (const { data } of items) {
      total += 1;
      if (data.readable) readable += 1;
      const v = verdict(data, s);
      if (v === 'sponsored') sponsored += 1;
      else if (v === 'filtered') filtered += 1;
      if (v !== 'sponsored' && data.readable && data.total > best) best = data.total;
    }
    return { total, sponsored, filtered, best, readable };
  }

  DS.order = { filtersActive, verdict, sortItems, summarize };
})(globalThis);
