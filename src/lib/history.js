// The 1-year low from Amazon's own price history on a product page, and checks for pages that
// mean "stop": a captcha or a sign-in wall.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  const YEAR = String.raw`(?:the\s+)?(?:last|past)?\s*(?:365\s+days|12\s+months|year|1[- ]year)`;

  function textPatterns(store, currency) {
    const M = DS.money.pattern(store, currency);
    // The amount before the words can be the low, as in "$20 is the lowest price in the last year",
    // or the price now, when the low after them has another currency or cannot be read.
    const is = currency ? String.raw`is\s+` : String.raw`(?:is\s+)?`;
    return [
      new RegExp(String.raw`lowest price in\s+${YEAR}\s*:?\s*(${M})`, 'i'),
      new RegExp(String.raw`1[- ]year low\s*:?\s*(${M})`, 'i'),
      new RegExp(String.raw`(?:365|12[- ]month)[- ]day low\s*:?\s*(${M})`, 'i'),
      new RegExp(String.raw`(${M})\s+${is}(?:the\s+)?lowest price in\s+${YEAR}(?!\s*:)`, 'i'),
    ];
  }

  /** A price as it could appear in page data: above zero, below a million, whole cents. */
  function plausibleMoney(n) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n >= 1e6) return null;
    return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n : null;
  }

  function numberFrom(value, store) {
    if (typeof value === 'number') return plausibleMoney(value);
    if (typeof value === 'string') return plausibleMoney(DS.money.amountIn(value, store, null));
    if (value && typeof value === 'object') {
      return numberFrom(value.amount != null ? value.amount : value.value, store);
    }
    return null;
  }

  /** The words of a data key: lowestPrice365 and lowest_price_365 both give lowest, price, 365. */
  function keyWords(key) {
    return String(key)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-zA-Z])(?=\d)|(\d)(?=[a-zA-Z])/g, '$1$2 ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  }

  const LOW_WORDS = new Set(['lowest', 'min', 'minimum']);
  // Other words a key for the lowest price may hold. A key with any other word, such as
  // minQuantity or minOrderSize, is about something else.
  const PRICE_WORDS = new Set([
    'price',
    'amount',
    'value',
    'cost',
    'year',
    'yearly',
    'annual',
    'month',
    'months',
    'day',
    'days',
    'last',
    'past',
    'in',
    'one',
    '1',
    '12',
    '365',
  ]);

  function isLowKey(words) {
    return (
      words.some((w) => LOW_WORDS.has(w)) &&
      words.every((w) => LOW_WORDS.has(w) || PRICE_WORDS.has(w))
    );
  }

  function isYearKey(words) {
    const text = ` ${words.join(' ')} `;
    return / (?:365|year|yearly|annual) | 12 months? /.test(text);
  }

  /** Looks through page data for a key such as lowestPrice365 or a "year" block with a minimum. */
  function findInData(node, inYear, store, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 12) return null;
    for (const [key, value] of Object.entries(node)) {
      const words = keyWords(key);
      const yearKey = isYearKey(words);
      if (isLowKey(words) && (yearKey || inYear)) {
        const n = numberFrom(value, store);
        if (n) return n;
      }
      if (value && typeof value === 'object') {
        const found = findInData(value, inYear || yearKey, store, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  /** The 1-year low shown on a product page in the given currency, or null when it has none. */
  function parseYearLow(doc, store, currency) {
    const body = doc.body || doc.documentElement;
    const text = DS.visibleText(body);
    for (const re of textPatterns(store, currency)) {
      const m = text.match(re);
      if (m) {
        const amount = DS.money.amountIn(m[1], store, currency);
        if (amount) return amount;
      }
    }
    // Amounts in the page's data do not say their currency, so they count only for the store's own.
    if (currency) return null;
    for (const s of doc.querySelectorAll(
      'script[type="a-state"], script[type="application/json"]',
    )) {
      const raw = s.textContent || '';
      if (!/365|year/i.test(raw)) continue;
      try {
        const found = findInData(JSON.parse(raw), false, store);
        if (found) return found;
      } catch (err) {
        if (err.name !== 'SyntaxError') DS.report(err); // Text that is not JSON is skipped.
      }
    }
    return null;
  }

  // Amazon's checks for automated traffic: the older captcha form and the newer checkpoint
  // page with a "Continue shopping" button.
  const CHECK_SEL = [
    'form[action*="validateCaptcha"]',
    '#captchacharacters',
    'form[action*="/checkpoint/"]',
    'form#checkpointForm',
    '#tmms-challenge',
  ].join(',');

  /** 'captcha', 'signin' or null. */
  function blockedReason(doc, url) {
    // Only the path counts: the search words can hold "captcha" too.
    const path = url ? new URL(url, location.href).pathname : '';
    if (/\/validateCaptcha|\/captcha(?:\/|$)|\/checkpoint\//i.test(path)) return 'captcha';
    if (/\/ap\/(?:signin|mfa)|\/ax\/claim/i.test(path)) return 'signin';
    if (doc.querySelector(CHECK_SEL)) return 'captcha';
    if (doc.querySelector('form[name="signIn"], #ap_email, #ap_password')) return 'signin';
    return null;
  }

  const cache = new Map();

  /**
   * Loads the product page once and reads its 1-year low in the currency of the item.
   * Resolves to { status: 'found', amount } | { status: 'none' } | { status: 'blocked' }
   * | { status: 'error' }.
   */
  function loadYearLow(url, store, currency) {
    const key = new URL(url, location.href).pathname + (currency ? ' ' + currency.id : '');
    if (!cache.has(key)) {
      const p = (async () => {
        try {
          const res = await DS.env.fetchSameOrigin(url).catch(() => null);
          if (!res) return { status: 'error' };
          const doc = DS.env.parseHtml(res.text);
          if (blockedReason(doc, res.url)) return { status: 'blocked' };
          if (!res.ok || !doc.querySelector('#productTitle, #title, #dp, #ppd')) {
            return { status: 'error' };
          }
          const amount = parseYearLow(doc, store, currency);
          return amount ? { status: 'found', amount } : { status: 'none' };
        } catch (err) {
          DS.report(err);
          return { status: 'error' };
        }
      })();
      cache.set(key, p);
      p.then((r) => {
        if (r.status === 'error' || r.status === 'blocked') cache.delete(key);
      });
    }
    return cache.get(key);
  }

  DS.history = { parseYearLow, blockedReason, loadYearLow, findInData };
})(globalThis);
