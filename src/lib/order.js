// Ordering and filtering of results. Works on the numbers from DS.price.analyze.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  function filtersActive(s) {
    return s.minPct > 0 || s.minSaved > 0 || s.couponsOnly || s.dealsOnly;
  }

  /**
   * 'sponsored', 'filtered' or null for an item that stays.
   * currency: the one of most items, when it is known. An amount saved in another one cannot be
   * compared with the least amount asked for, so such an item does not pass that filter.
   */
  function verdict(d, s, currency = d.currency) {
    if (s.hideSponsored && d.sponsored) return 'sponsored';
    if (!filtersActive(s)) return null;
    if (!d.readable) return 'filtered';
    if (s.minPct > 0 && d.total < s.minPct) return 'filtered';
    if (s.minSaved > 0) {
      if (!DS.money.same(d.currency, currency) || d.saved < s.minSaved) return 'filtered';
    }
    if (s.couponsOnly && d.couponPrice == null) return 'filtered';
    if (s.dealsOnly && !d.deal) return 'filtered';
    return null;
  }

  const KEYS = {
    pct: (d) => -d.total,
    saved: (d) => -d.saved,
    price: (d) => d.finalPrice,
  };

  // These orders compare amounts of money, not percentages.
  const BY_AMOUNT = new Set(['saved', 'price']);

  /**
   * Sorts items of the form { data, index } for the chosen order. Items without a price go
   * last; ties keep Amazon's order. When amounts are compared, only items in the currency of
   * most of them can be; those in any other one come after them, in Amazon's order.
   */
  function sortItems(items, order) {
    const key = KEYS[order];
    const fits = BY_AMOUNT.has(order) ? DS.money.comparable(items.map((i) => i.data)) : () => true;
    return [...items].sort((a, b) => {
      if (key) {
        const ra = a.data && a.data.readable;
        const rb = b.data && b.data.readable;
        if (ra !== rb) return ra ? -1 : 1;
        const fa = ra && fits(a.data);
        const fb = rb && fits(b.data);
        if (fa !== fb) return fa ? -1 : 1;
        if (fa && fb) {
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
   * same product takes its number, and any other new card comes last. When every card is new, the
   * page either drew the same cards again where they were, or brought a new list in its own order.
   * last: what shown() returned after the previous pass.
   */
  function number(cards, sorted, last) {
    const fresh = cards.filter((c) => !c.dataset.dsOrder);
    const sameProducts = () =>
      cards.length === last.length &&
      cards.filter((c, i) => DS.card.asinOf(c) === last[i].asin).length > cards.length / 2;
    if (!sorted || (fresh.length === cards.length && !sameProducts())) {
      cards.forEach((c, i) => (c.dataset.dsOrder = String(i)));
      return;
    }
    if (!fresh.length) return;
    const used = new Set(cards.map((c) => Number(c.dataset.dsOrder || -1)));
    const gone = last.filter((old) => !used.has(old.index));
    let next = Math.max(...used, ...gone.map((old) => old.index)) + 1;
    const take = (c, fits) => {
      const asin = DS.card.asinOf(c);
      const at = gone.findIndex((old) => old.asin === asin && fits(old));
      if (at >= 0) c.dataset.dsOrder = String(gone.splice(at, 1)[0].index);
      return at >= 0;
    };
    // A product can be there twice, as a sponsored and as a normal result.
    const others = fresh.filter((c) => {
      const sponsored = DS.card.isSponsored(c);
      return !take(c, (old) => DS.card.isSponsored(old.el) === sponsored);
    });
    for (const c of others) {
      if (!take(c, () => true)) c.dataset.dsOrder = String(next++);
    }
  }

  /** The cards as they are shown now, for number() to compare the next pass with. */
  function shown(cards) {
    return cards.map((c) => ({
      el: c,
      asin: DS.card.asinOf(c),
      index: Number(c.dataset.dsOrder),
    }));
  }

  /** Counts for the status line. */
  function summarize(items, s) {
    let total = 0;
    let sponsored = 0;
    let filtered = 0;
    let best = 0;
    let readable = 0;
    const currency = DS.money.mostUsed(items.map((i) => i.data));
    for (const { data } of items) {
      total += 1;
      if (data.readable) readable += 1;
      const v = verdict(data, s, currency);
      if (v === 'sponsored') sponsored += 1;
      else if (v === 'filtered') filtered += 1;
      if (v !== 'sponsored' && data.readable && data.total > best) best = data.total;
    }
    return { total, sponsored, filtered, best, readable };
  }

  DS.order = { filtersActive, verdict, sortItems, number, shown, summarize };
})(globalThis);
