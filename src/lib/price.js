// What price labels and coupons mean, and the discount math. Reading and writing the amounts
// themselves is in money.js.
// Everything here works on plain values, so it can be tested without a page.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  const round1 = (n) => Math.round(n * 10) / 10;

  /**
   * What a reference price label means.
   * Returns typical, was, list, rrp, low30, ignore, or unknown ('' gives null).
   */
  function classifyLabel(label) {
    const t = DS.normalize(label).toLowerCase();
    if (!t) return null;
    if (
      /one[- ]time|subscribe|new price|\bused\b|renewed|pre-owned|refurbished|trade-in/.test(t) ||
      /\bper\s+(?:count|unit|item|ounce|oz|pound|lb|kg|100\s?g|g|ml|l|litre|liter|fl)\b/.test(t) ||
      /\/\s*(?:count|unit|item|ounce|oz|fl oz|pound|lb|kg|100\s?g|g|ml|100\s?ml|l)\b/.test(t)
    ) {
      return 'ignore';
    }
    if (/typical/.test(t)) return 'typical';
    if (/lowest price in (?:the )?(?:last |past )?30 days|30[- ]day low/.test(t)) return 'low30';
    if (/\bwas\b/.test(t)) return 'was';
    if (/\brrp\b/.test(t)) return 'rrp';
    if (/\blist\b/.test(t)) return 'list';
    return 'unknown';
  }

  /** Short word shown on the badge for each kind of reference price. */
  const REF_WORDS = {
    typical: 'Typical',
    was: 'Was',
    list: 'List',
    rrp: 'RRP',
    low30: '30-day low',
  };

  /** What each reference price means, in Amazon's own terms. */
  const REF_MEANINGS = {
    typical: 'Typical price: the median price customers paid on Amazon over the last 90 days.',
    was: 'Was price: an older name Amazon uses for the typical price, the median price customers paid over the last 90 days.',
    list: "List price: the maker's or seller's suggested price. Amazon shows it only when recent sales or another retailer's price back it up.",
    rrp: "RRP: the maker's recommended retail price. Amazon shows it only when recent sales or another retailer's price back it up.",
    low30: 'Lowest price in 30 days: the lowest price on Amazon over the last 30 days.',
  };

  // Which reference wins when a card shows more than one.
  const REF_PRIORITY = ['typical', 'was', 'list', 'rrp', 'low30'];

  const PCT = String.raw`(\d{1,2}(?:\.\d+)?)\s?%`;
  const WORD = String.raw`(?:coupon|voucher)`;

  /** Every coupon wording, for amounts that match the pattern MONEY. */
  function couponPatterns(MONEY) {
    return [
      {
        kind: 'final',
        re: new RegExp(String.raw`you pay\s*(${MONEY})\s*with\s+(?:a\s+|the\s+)?${WORD}`, 'i'),
      },
      { kind: 'pct', re: new RegExp(String.raw`${PCT}\s*off\s+${WORD}\s+applied`, 'i') },
      { kind: 'pct', re: new RegExp(String.raw`${PCT}\s+${WORD}\s+applied`, 'i') },
      { kind: 'amount', re: new RegExp(String.raw`(${MONEY})\s*off\s+${WORD}\s+applied`, 'i') },
      { kind: 'amount', re: new RegExp(String.raw`(${MONEY})\s+${WORD}\s+applied`, 'i') },
      {
        kind: 'pct',
        re: new RegExp(
          String.raw`save\s+(?:an\s+extra\s+)?${PCT}\s*(?:with|on)\s+(?:a\s+|the\s+)?${WORD}`,
          'i',
        ),
      },
      {
        kind: 'amount',
        re: new RegExp(
          String.raw`save\s+(?:an\s+extra\s+)?(${MONEY})\s*(?:with|on)\s+(?:a\s+|the\s+)?${WORD}`,
          'i',
        ),
      },
      { kind: 'pct', re: new RegExp(String.raw`apply\s+${PCT}\s*(?:off\s+)?${WORD}`, 'i') },
      { kind: 'amount', re: new RegExp(String.raw`apply\s+(${MONEY})\s*(?:off\s+)?${WORD}`, 'i') },
      { kind: 'pct', re: new RegExp(String.raw`${PCT}\s*off\s+(?:with\s+)?${WORD}`, 'i') },
      { kind: 'amount', re: new RegExp(String.raw`(${MONEY})\s*off\s+(?:with\s+)?${WORD}`, 'i') },
    ];
  }

  const patternsFor = new Map(); // by the pattern of an amount

  /**
   * Finds a coupon or voucher in visible card text. An amount counts only in the currency of
   * the price.
   * Returns { kind: 'pct' | 'amount' | 'final', value, text } or null.
   */
  function parseCoupon(text, store, currency) {
    const t = DS.normalize(text);
    if (!/coupon|voucher/i.test(t)) return null;
    const money = DS.money.pattern(store, currency);
    if (!patternsFor.has(money)) patternsFor.set(money, couponPatterns(money));
    for (const { kind, re } of patternsFor.get(money)) {
      const m = t.match(re);
      if (!m) continue;
      const value = kind === 'pct' ? parseFloat(m[1]) : DS.money.amountIn(m[1], store, currency);
      if (!(value > 0)) continue;
      if (kind === 'pct' && value >= 100) continue;
      return { kind, value, text: m[0] };
    }
    return null;
  }

  /** Price after the coupon, or null when the coupon does not lower this price. */
  function priceAfterCoupon(price, coupon, currency) {
    if (price == null || !coupon) return null;
    let after = null;
    if (coupon.kind === 'pct') {
      // Whole cents times thousandths of a percent, so float noise cannot push an exact half
      // cent down. Another currency can have no cents, or three decimals.
      const unit = 10 ** (currency ? currency.digits : 2);
      const left = 100000 - Math.round(coupon.value * 1000);
      after = Math.round((Math.round(price * unit) * left) / 100000) / unit;
    } else if (coupon.kind === 'amount') after = price - coupon.value;
    else if (coupon.kind === 'final') after = coupon.value;
    if (after == null || !(after > 0) || after >= price) return null;
    return DS.money.round(after, currency);
  }

  /** Percent off, unrounded. Round it once, with shownPercent, for anything shown. */
  function exactPercentOff(reference, now) {
    if (!(reference > 0) || now == null || !(now >= 0) || now >= reference) return 0;
    return (1 - now / reference) * 100;
  }

  /**
   * The whole number shown on badges, rounded once from the unrounded value. The tiny nudge
   * keeps float noise, such as 19.99999 for an exact 20, from showing one point low.
   */
  function shownPercent(exact) {
    return Math.round(exact + 1e-9);
  }

  /** Badge shade: 0 (no discount) to 5 (60% or more). */
  function level(pct) {
    if (pct >= 60) return 5;
    if (pct >= 40) return 4;
    if (pct >= 25) return 3;
    if (pct >= 10) return 2;
    if (pct >= 1) return 1;
    return 0;
  }

  function chooseReference(price, refs) {
    if (price == null) return null;
    const usable = (refs || []).filter(
      (r) => REF_WORDS[r.kind] && r.amount != null && r.amount > price,
    );
    usable.sort((a, b) => REF_PRIORITY.indexOf(a.kind) - REF_PRIORITY.indexOf(b.kind));
    return usable[0] || null;
  }

  /**
   * Turns the facts read from a card into the numbers the badges, sorts and filters use.
   * facts: { price, currency, refs: [{ kind, amount }], coupon, primeOnly, low30, deal, inCart, sponsored }
   */
  function analyze(facts) {
    const price = facts.price == null ? null : facts.price;
    const currency = facts.currency || null;
    const ref = chooseReference(price, facts.refs);
    const pctExact = ref ? exactPercentOff(ref.amount, price) : 0;
    const pct = shownPercent(pctExact);
    const couponPrice = priceAfterCoupon(price, facts.coupon, currency);
    const finalPrice = couponPrice != null ? couponPrice : price;
    const base = ref ? ref.amount : price;
    const totalExact = base != null && finalPrice != null ? exactPercentOff(base, finalPrice) : 0;
    const total = shownPercent(totalExact);
    const couponExact = couponPrice != null ? exactPercentOff(price, couponPrice) : 0;
    const saved =
      base != null && finalPrice != null ? DS.money.round(base - finalPrice, currency) : 0;
    const suggested = !!ref && (ref.kind === 'list' || ref.kind === 'rrp');
    return {
      ...facts,
      price,
      currency,
      ref,
      pctExact,
      pct,
      couponPrice,
      couponPct: shownPercent(couponExact),
      finalPrice,
      totalExact,
      total,
      saved,
      level: level(pct),
      checkHistory: suggested && pct >= 60,
      low30: !!facts.low30 || (!!ref && ref.kind === 'low30'),
      readable: price != null,
    };
  }

  DS.price = {
    classifyLabel,
    parseCoupon,
    priceAfterCoupon,
    exactPercentOff,
    shownPercent,
    level,
    chooseReference,
    analyze,
    round1,
    REF_WORDS,
    REF_MEANINGS,
  };
})(globalThis);
