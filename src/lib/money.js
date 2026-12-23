// Everything that reads and writes money: amounts in text and in Amazon's markup, and how an
// amount is shown.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  /** An amount in running text, as part of a longer pattern. */
  const MONEY = String.raw`(?:[A-Z]{1,3}\s?)?[$£€]\s?\d[\d,]*(?:\.\d{1,2})?`;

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

  const roundCents = (n) => Math.round(n * 100) / 100;

  /**
   * The amount from the visual half of a split price: symbol, whole part and fraction. The
   * whole part holds the decimal point in its own span, so only its digits are kept.
   */
  function splitAmount(priceEl) {
    const whole = priceEl.querySelector('.a-price-whole');
    if (!whole) return null;
    let digits = '';
    for (const n of whole.childNodes) {
      if (n.nodeType === 1 && n.matches('.a-price-decimal')) continue;
      digits += n.textContent;
    }
    digits = digits.replace(/\D/g, '');
    if (!digits) return null;
    const fractionEl = priceEl.querySelector('.a-price-fraction');
    const fraction = fractionEl ? fractionEl.textContent.replace(/\D/g, '') : '';
    const value = parseFloat(fraction ? `${digits}.${fraction}` : digits);
    return Number.isFinite(value) ? value : null;
  }

  function amountOf(priceEl) {
    const off = priceEl.querySelector('.a-offscreen');
    if (off && DS.normalize(off.textContent)) return parseAmount(off.textContent);
    // Product pages can leave the screen reader copy blank and show only the split parts.
    const split = splitAmount(priceEl);
    if (split != null) return split;
    return parseAmount(DS.visibleText(priceEl));
  }

  const formatters = new Map();

  /** Formats an amount the way the store shows it, for example $1,299.99 or £8.50. */
  function formatMoney(amount, store) {
    if (amount == null || !Number.isFinite(amount)) return '';
    const s = store || DS.stores.STORES['www.amazon.com'];
    let f = formatters.get(s.id);
    if (!f) {
      f = new Intl.NumberFormat(s.locale, {
        style: 'currency',
        currency: s.currency,
        currencyDisplay: 'narrowSymbol',
      });
      formatters.set(s.id, f);
    }
    return f.format(amount);
  }

  DS.money = { MONEY, parseAmount, roundCents, amountOf, formatMoney };
})(globalThis);
