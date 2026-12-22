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

  /**
   * Remembers where the page itself put each card, in data-ds-order. As long as the list still
   * is in the page's own order (sorted is false), the page decides, so a card it redraws, inserts
   * or lets the user drag stays there. While the list is sorted, a card that replaces one of the
   * same product takes its number, and any other new card comes last.
   * last: the items of the previous pass, { data: { asin }, el, index }.
   */
  function number(cards, sorted, last) {
    if (!sorted) {
      cards.forEach((c, i) => (c.dataset.dsOrder = String(i)));
      return;
    }
    const fresh = cards.filter((c) => !c.dataset.dsOrder);
    if (!fresh.length) return;
    const gone = new Map();
    for (const item of last) {
      if (item.data.asin && !item.el.isConnected) gone.set(item.data.asin, item.index);
    }
    let next = Math.max(-1, ...cards.map((c) => Number(c.dataset.dsOrder || -1))) + 1;
    for (const index of gone.values()) next = Math.max(next, index + 1);
    for (const c of fresh) {
      const asin = DS.card.asinOf(c);
      const index = gone.has(asin) ? gone.get(asin) : next++;
      gone.delete(asin);
      c.dataset.dsOrder = String(index);
    }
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

  DS.order = { filtersActive, verdict, sortItems, number, summarize };
})(globalThis);
