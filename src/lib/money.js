// Everything that reads and writes money: amounts in text and in Amazon's markup, and how an
// amount is shown.
//
// Amazon can show a shopper abroad prices in another currency than the store's own. Every price
// is therefore read together with its currency: null for the store's own, else how the page
// writes it, as { id, mark, before, gap, group, point, digits }. Two amounts may be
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

  // A price element holds only a price, so its currency mark is what touches the number: a sign
  // with up to three capital letters in front, or three capital letters.
  const MARK = String.raw`((?:(?<!\p{L})[A-Z]{1,3})?\p{Sc}|(?<!\p{L})[A-Z]{3}(?!\p{L}))`;
  // As above, thousands split by a space need something that shows where the number ends.
  const GROUPED = String.raw`\d{1,3}(?:\s\d{3})+`;
  const MARK_FIRST = new RegExp(
    String.raw`${MARK}(\s?)(${GROUPED}(?:[.,]\d{1,3}(?!\d)|(?=\s*$))|\d[\d.,]*)`,
    'u',
  );
  const MARK_LAST = new RegExp(String.raw`(${GROUPED}(?:[.,]\d{1,3})?|\d[\d.,]*)(\s?)${MARK}`, 'u');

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
        /^[A-Z]{3}$/.test(mark) &&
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
    return { amount, digits, point, group };
  }

  /**
   * Reads a price text as { amount, currency }, or null when it holds no amount. A price whose
   * mark is not known gets a currency with an empty mark, so it is never shown with a wrong one.
   */
  function read(text, store) {
    // Direction marks, as in Hebrew and Arabic text, can stand between a number and its mark.
    const t = String(text == null ? '' : text)
      .replace(/[\u200e\u200f\u061c]/g, '')
      .replace(/\s{2,}|[\t\r\n]/g, ' ');
    const first = t.match(MARK_FIRST);
    const [, a, gap, b] = first || t.match(MARK_LAST) || [];
    const [mark, number] = first ? [a, b] : [b, a];
    if (mark && !store.marks.includes(mark)) {
      const { amount, ...style } = readNumber(number, mark, !!first);
      return { amount, currency: { id: mark, mark, before: !!first, gap, ...style } };
    }
    const amount = parseAmount(text);
    if (amount == null) return null;
    const own = mark || t.includes(store.marks[0]) || !/[\p{L}\p{Sc}]/u.test(t);
    if (own) return { amount, currency: null };
    const found = t.match(AMOUNT)[0];
    if (/\d/.test(t.replace(found, ''))) return null;
    const { amount: value, ...style } = readNumber(found, '', true);
    const id = t.replace(/[\d\s.,]/g, '');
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

  /**
   * An amount in running text with the mark of the given currency, as part of a longer pattern
   * with the i flag. The words around it are English, so the number is written the English way.
   * Read what it finds with amountIn, which refuses "HK$5" for "$" and "NEUR 5" for "EUR".
   */
  function pattern(store, currency) {
    const { mark, before, digits } = currency || { mark: store.marks[0], before: true };
    if (!mark) return '(?!)';
    const sign = mark.replace(/\p{Sc}/u, '\\$&');
    const number = String.raw`\d[\d,]*(?:\.\d{1,${digits === 3 ? 3 : 2}})?`;
    if (!before) return String.raw`(?<![\d.,]|\d\s)${number}\s?${sign}(?![A-Z])`;
    // Another way to write a number is not read, rather than read in part.
    const end = currency ? String.raw`(?![.,]?\d|\s\d{3})` : '';
    return String.raw`(?:[A-Z]{1,3}\s?)?${sign}\s?${number}${end}`;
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

  /** The mark to show in a label, such as "$ saved". Empty when it is not known. */
  function markOf(store, currency) {
    return currency ? currency.mark : store.marks[0];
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
    const { mark, before, gap, group, point, digits } = currency;
    // A coupon of 5.50 off a price without decimals still needs them.
    const exact = Number(amount.toFixed(digits)) === round(amount, currency);
    const [whole, cents] = amount.toFixed(exact ? digits : Math.max(2, digits)).split('.');
    const number = whole.replace(/\B(?=(?:\d{3})+$)/g, group) + (cents ? point + cents : '');
    return before ? mark + gap + number : number + gap + mark;
  }

  DS.money = {
    parseAmount,
    read,
    readPrice,
    pattern,
    amountIn,
    same,
    markOf,
    round,
    write,
  };
})(globalThis);
