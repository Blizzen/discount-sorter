// Everything that reads and writes money: amounts in text and in Amazon's markup, and how an
// amount is shown.
//
// Amazon can show a shopper abroad prices in another currency than the store's own. Every price
// is therefore read together with its currency: null for the store's own, else how the page
// writes it, as { id, mark, before, gap, group, point, digits, lakh }. Two amounts may be
// compared only when same() says their currencies are the same.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  // Thousands split by a space, as amazon.ca writes them in French. The space counts only when
  // cents or a currency sign follow, so "$5 100 count" is not read as 5100.
  const SPACED = /(?<![$£€]\s?)\d{1,3}(?:\s\d{3})+(?:[.,]\d{2}(?!\d)|(?=\s?[$£€]))/;
  const AMOUNT = new RegExp(`${SPACED.source}|\\d[\\d.,]*`);

  /**
   * Reads the first amount in a price text, whatever its currency: "$1,299.99", "£8.50",
   * "CDN$ 5", "1.299,99 €", "1 299,99 $".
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

  // The number in an amount of another currency. As above, thousands split by a space need
  // something that shows where the number ends.
  const GROUPED = String.raw`\d{1,3}(?:[\s'’]\d{3})+`;
  const PLAIN = String.raw`\d[\d.,]*`;
  const NUMBER_AFTER_MARK = String.raw`${GROUPED}(?:[.,]\d{1,3}(?!\d)|(?=\s*$))|${PLAIN}`;
  const NUMBER_BEFORE_MARK = String.raw`${GROUPED}(?:[.,]\d{1,3})?|${PLAIN}`;

  let codes = null; // the three-letter codes the browser knows
  let marked = null; // finds each amount with a currency mark

  function prepare() {
    if (marked) return;
    codes = new Set(Intl.supportedValuesOf('currency'));
    const code = `(?:${[...codes].join('|')})`;
    // Before the number: "€", "CDN$", "US $" or "EUR". After it: "€", "$ US" or "EUR".
    const before = String.raw`(?:(?:(?<!\p{L})(?<l1>[A-Z]{1,3})(?<s1>\s?))?(?<sign1>\p{Sc})|(?<!\p{L})(?<code1>${code}))`;
    const after = String.raw`(?:(?<sign2>\p{Sc})(?:(?<s2>\s?)(?<l2>[A-Z]{2,3})(?!\p{L}))?|(?<code2>${code})(?!\p{L}))`;
    marked = new RegExp(
      String.raw`${before}(?<gap1>\s?)(?<n1>${NUMBER_AFTER_MARK})` +
        String.raw`|(?<![\d.,])(?<n2>${NUMBER_BEFORE_MARK})(?<gap2>\s?)${after}(?!\s?\d)`,
      'u',
    );
  }

  /** The currency mark next to a number, or null when it is the store's own. */
  function foreignMark(g, store) {
    const code = g.code1 || g.code2;
    if (code) return code === store.currency ? null : code;
    const sign = g.sign1 || g.sign2;
    const letters = g.l1 || g.l2 || '';
    const space = g.s1 || g.s2 || '';
    const own = letters === store.currency || store.prefixes.includes(letters);
    // Letters are part of the mark when they touch the sign in front of the number, as in "HK$5".
    // Elsewhere they can be a word, so they must name a currency: "$ US" or "USD $".
    const named = codes.has(letters) || codes.has(letters + 'D');
    if (!letters || !(own || named || (g.l1 && !space))) return sign === store.sign ? null : sign;
    if (own && sign === store.sign) return null;
    return g.sign1 ? letters + space + sign : sign + space + letters;
  }

  /** The value of a number in another currency, and how it is written. */
  function readNumber(text, mark, before) {
    const s = text.replace(/[.,]+$/, '');
    const at = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    const tail = at < 0 ? 0 : s.length - at - 1;
    let digits = tail <= 2 ? tail : 0;
    if (tail === 3 && s.indexOf(s[at]) === at) {
      // "8.251" is 8 dinars, but 8251 in most currencies. After another separator, as in
      // "1,250.500", the last one always starts the decimals.
      const three =
        codes.has(mark) &&
        new Intl.NumberFormat('en', { style: 'currency', currency: mark }).resolvedOptions()
          .maximumFractionDigits === 3;
      if (/\D/.test(s.slice(0, at)) || (three && (s[at] === '.' || !before))) digits = 3;
    }
    const whole = digits ? s.slice(0, at) : s;
    const amount = parseFloat(whole.replace(/\D/g, '') + (digits ? '.' + s.slice(at + 1) : ''));
    let point = digits ? s[at] : null;
    let group = (whole.match(/\D/) || [null])[0];
    // A price too small to show how thousands are split leaves only a guess.
    if (group == null) group = whole.length > 3 ? '' : point === ',' ? '\u00a0' : ',';
    if (!point) point = group === ',' || group === '' ? '.' : ',';
    return { amount, digits, point, group, lakh: /\d,\d\d,\d{3}/.test(whole) };
  }

  /**
   * Reads a price text as { amount, currency }, or null when it holds no amount. A price whose
   * mark is not known gets a currency with an empty mark, so it is never shown with a wrong one.
   */
  function read(text, store) {
    prepare();
    const t = String(text == null ? '' : text).replace(/\s{2,}|[\t\r\n]/g, ' ');
    const g = (t.match(marked) || {}).groups;
    const mark = g ? foreignMark(g, store) : null;
    if (mark) {
      const before = !!g.n1;
      const { amount, ...style } = readNumber(g.n1 || g.n2, mark, before);
      const gap = (before ? g.gap1 : g.gap2) || '';
      return { amount, currency: { id: mark.replace(/\s/g, ''), mark, before, gap, ...style } };
    }
    const amount = parseAmount(text);
    if (amount == null) return null;
    if (g || t.includes(store.sign) || !/[\p{L}\p{Sc}]/u.test(t)) return { amount, currency: null };
    const number = t.match(AMOUNT)[0];
    if (/\d/.test(t.replace(number, ''))) return null;
    const id = t.replace(/[\d\s.,]/g, '');
    const { amount: value, ...style } = readNumber(number.replace(/\s$/, ''), '', true);
    return { amount: value, currency: { id, mark: '', before: true, gap: '', ...style } };
  }

  /**
   * The parts of the visual half of a split price: the text they make up, and the amount. The
   * whole part holds the decimal point in its own span, so only its digits are kept.
   */
  function splitPrice(priceEl) {
    const whole = priceEl.querySelector('.a-price-whole');
    if (!whole) return null;
    let text = '';
    for (const n of whole.childNodes) {
      if (n.nodeType === 1 && n.matches('.a-price-decimal')) continue;
      text += n.textContent;
    }
    const digits = text.replace(/\D/g, '');
    if (!digits) return null;
    const fractionEl = priceEl.querySelector('.a-price-fraction');
    const fraction = fractionEl ? fractionEl.textContent.replace(/\D/g, '') : '';
    const amount = parseFloat(fraction ? `${digits}.${fraction}` : digits);
    if (fraction) {
      const point = DS.normalize((whole.querySelector('.a-price-decimal') || {}).textContent);
      text = text.trim() + (point || '.') + fraction;
    }
    const symbol = priceEl.querySelector('.a-price-symbol');
    const mark = symbol ? DS.normalize(symbol.textContent) : '';
    const gap = /\p{L}$/u.test(mark) ? '\u00a0' : '';
    const first = !symbol || symbol.compareDocumentPosition(whole) & 4; // whole comes later
    return { amount, text: first ? mark + gap + text.trim() : text.trim() + '\u00a0' + mark };
  }

  /** Reads one of Amazon's price elements as { amount, currency }, or null. */
  function readPrice(priceEl, store) {
    const off = priceEl.querySelector('.a-offscreen');
    if (off && DS.normalize(off.textContent)) return read(off.textContent, store);
    // Product pages can leave the screen reader copy blank and show only the split parts.
    const split = splitPrice(priceEl);
    if (!split) return read(DS.visibleText(priceEl), store);
    const found = read(split.text, store);
    return found && { amount: split.amount, currency: found.currency };
  }

  const literal = (text) => text.replace(/[$.*+?^()[\]{}|\\]/g, '\\$&').replace(/\s/g, '\\s?');

  /**
   * An amount in running text with the mark of the given currency, as part of a longer pattern
   * with the i flag. Read what it finds with amountIn, which also refuses "HK$5" for "$".
   */
  function pattern(store, currency) {
    const letters = String.raw`(?:[A-Z]{1,3}\s?)?`;
    if (!currency) return String.raw`${letters}${literal(store.sign)}\s?\d[\d,]*(?:\.\d{1,2})?`;
    const { mark, before, group } = currency;
    if (!mark) return '(?!)';
    if (!before) {
      const end = /[A-Z]$/.test(mark) ? '(?![A-Z])' : '';
      return String.raw`(?<![\d.,])(?:${NUMBER_BEFORE_MARK})\s?${literal(mark)}${end}(?!\s?\d)`;
    }
    const start = /^[A-Z]/.test(mark) ? '(?<![A-Z])' : letters;
    const cents = String.raw`\d+(?:[.,]\d{3})*[.,]\d{1,2}`;
    // Without cents, a number that another group follows, as in "1 299", can be cut short.
    const plain = String.raw`\d+(?:[.,]\d+)*(?![\s'’]\d{3}(?!\d))`;
    const grouped = /[\s'’]/.test(group) ? String.raw`${GROUPED}(?:[.,]\d{1,3})?|` : '';
    return String.raw`${start}${literal(mark)}\s?(?:${grouped}${cents}|${plain})(?!\d|[.,]\d)`;
  }

  /** The amount in a text that pattern found, or null when it is in another currency. */
  function amountIn(text, store, currency) {
    const found = read(text, store);
    return found && same(found.currency, currency) ? found.amount : null;
  }

  const idOf = (currency) => (currency ? currency.id : '');

  /** Whether amounts in these two currencies may be compared. */
  function same(a, b) {
    return idOf(a) === idOf(b);
  }

  /** The currency of most of these items, not counting items without a price. */
  function mostUsed(items) {
    const counts = new Map();
    let best = null;
    for (const d of items) {
      if (!d || !d.readable) continue;
      const entry = counts.get(idOf(d.currency)) || { currency: d.currency || null, count: 0 };
      entry.count += 1;
      counts.set(idOf(d.currency), entry);
    }
    for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
    return best && best.currency;
  }

  /** A test for the items whose amounts can be compared: those in the currency of most. */
  function comparable(items) {
    const currency = mostUsed(items);
    return (d) => same(d.currency, currency);
  }

  /** The mark to show in a label, such as "$ saved". Empty when it is not known. */
  function markOf(store, currency) {
    return currency ? currency.mark : store.sign;
  }

  /** Removes float noise from a sum or difference of amounts. */
  function round(n, currency) {
    const unit = 10 ** Math.max(2, currency ? currency.digits : 2);
    return Math.round(n * unit) / unit;
  }

  const formatters = new Map();

  function writeOwn(amount, store) {
    let f = formatters.get(store.id);
    if (!f) {
      f = new Intl.NumberFormat(store.locale, {
        style: 'currency',
        currency: store.currency,
        currencyDisplay: 'narrowSymbol',
      });
      formatters.set(store.id, f);
    }
    return f.format(amount);
  }

  /**
   * Writes an amount: "$1,299.99" or "£8.50" in the store's own currency, and in another one
   * the way the page writes the price it was read with.
   */
  function write(amount, store, currency) {
    if (amount == null || !Number.isFinite(amount)) return '';
    if (!currency) return writeOwn(amount, store);
    const { mark, before, gap, group, point, digits, lakh } = currency;
    // A coupon of 5.50 off a price without decimals still needs them.
    const exact = Number(amount.toFixed(digits)) === round(amount, currency);
    const [whole, cents] = amount.toFixed(exact ? digits : Math.max(2, digits)).split('.');
    const groups = lakh ? /\B(?=(?:\d{2})*\d{3}$)/g : /\B(?=(?:\d{3})+$)/g;
    const number = whole.replace(groups, group) + (cents ? point + cents : '');
    return before ? mark + gap + number : number + gap + mark;
  }

  DS.money = {
    parseAmount,
    read,
    readPrice,
    pattern,
    amountIn,
    same,
    mostUsed,
    comparable,
    markOf,
    round,
    write,
  };
})(globalThis);
