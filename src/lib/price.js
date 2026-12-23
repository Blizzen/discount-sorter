// Reading prices, reference prices and coupons from text, and the discount math.
// Everything here works on plain values, so it can be tested without a page.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  // Thousands split by a space, as amazon.ca writes them in French. The space counts only when
  // cents or a currency sign follow, so "$5 100 count" is not read as 5100.
  const SPACED = /(?<![$£€]\s?)\d{1,3}(?:\s\d{3})+(?:[.,]\d{2}(?!\d)|(?=\s?[$£€]))/;
  const AMOUNT = new RegExp(`${SPACED.source}|\\d[\\d.,]*`);

  /**
   * Reads the first amount in a price text: "$1,299.99", "£8.50", "CDN$ 5", "1.299,99 €",
   * "1 299,99 $".
   */
  function parseAmount(text) {
    if (text == null) return null;
    const m = String(text).match(AMOUNT);
    if (!m) return null;
    const s = m[0].replace(/\s/g, '').replace(/[.,]+$/, '');
    const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    const decimals = lastSep >= 0 ? s.length - lastSep - 1 : 0;
    let normalized;
    if (lastSep >= 0 && decimals > 0 && decimals <= 2) {
      normalized = s.slice(0, lastSep).replace(/[.,]/g, '') + '.' + s.slice(lastSep + 1);
    } else {
      normalized = s.replace(/[.,]/g, '');
    }
    const value = parseFloat(normalized);
    return Number.isFinite(value) ? value : null;
  }

  const round1 = (n) => Math.round(n * 10) / 10;
  const roundCents = (n) => Math.round(n * 100) / 100;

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

  const MONEY = String.raw`(?:[A-Z]{1,3}\s?)?[$£€]\s?\d[\d,]*(?:\.\d{1,2})?`;
  const PCT = String.raw`(\d{1,2}(?:\.\d+)?)\s?%`;
  const WORD = String.raw`(?:coupon|voucher)`;

  const COUPON_PATTERNS = [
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

  /**
   * Finds a coupon or voucher in visible card text.
   * Returns { kind: 'pct' | 'amount' | 'final', value, text } or null.
   */
  function parseCoupon(text) {
    const t = DS.normalize(text);
    if (!/coupon|voucher/i.test(t)) return null;
    for (const { kind, re } of COUPON_PATTERNS) {
      const m = t.match(re);
      if (!m) continue;
      const value = kind === 'pct' ? parseFloat(m[1]) : parseAmount(m[1]);
      if (!(value > 0)) continue;
      if (kind === 'pct' && value >= 100) continue;
      return { kind, value, text: m[0] };
    }
    return null;
  }

  /** Price after the coupon, or null when the coupon does not lower this price. */
  function priceAfterCoupon(price, coupon) {
    if (price == null || !coupon) return null;
    let after = null;
    if (coupon.kind === 'pct') {
      // Whole cents times thousandths of a percent, so float noise cannot push an exact half
      // cent down.
      const left = 100000 - Math.round(coupon.value * 1000);
      after = Math.round((Math.round(price * 100) * left) / 100000) / 100;
    } else if (coupon.kind === 'amount') after = price - coupon.value;
    else if (coupon.kind === 'final') after = coupon.value;
    if (after == null || !(after > 0) || after >= price) return null;
    return roundCents(after);
  }

  /** Percent off, unrounded. Round it once, with shownPercent, for anything shown. */
  function exactPercentOff(reference, now) {
    if (!(reference > 0) || now == null || !(now >= 0) || now >= reference) return 0;
    return (1 - now / reference) * 100;
  }

  /** Percent off to one decimal, for text that shows a decimal. */
  function percentOff(reference, now) {
    return round1(exactPercentOff(reference, now));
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
   * facts: { price, refs: [{ kind, amount }], coupon, primeOnly, low30, deal, inCart, sponsored }
   */
  function analyze(facts) {
    const price = facts.price == null ? null : facts.price;
    const ref = chooseReference(price, facts.refs);
    const pctExact = ref ? exactPercentOff(ref.amount, price) : 0;
    const pct = shownPercent(pctExact);
    const couponPrice = priceAfterCoupon(price, facts.coupon);
    const finalPrice = couponPrice != null ? couponPrice : price;
    const base = ref ? ref.amount : price;
    const totalExact = base != null && finalPrice != null ? exactPercentOff(base, finalPrice) : 0;
    const total = shownPercent(totalExact);
    const couponExact = couponPrice != null ? exactPercentOff(price, couponPrice) : 0;
    const saved = base != null && finalPrice != null ? roundCents(base - finalPrice) : 0;
    const suggested = !!ref && (ref.kind === 'list' || ref.kind === 'rrp');
    return {
      ...facts,
      price,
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
    parseAmount,
    classifyLabel,
    parseCoupon,
    priceAfterCoupon,
    exactPercentOff,
    percentOff,
    shownPercent,
    level,
    chooseReference,
    analyze,
    round1,
    roundCents,
    REF_WORDS,
    REF_MEANINGS,
    MONEY,
  };
})(globalThis);
