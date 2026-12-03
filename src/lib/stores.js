// The English-language stores this version supports, and how each one writes money.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  const STORES = {
    'www.amazon.com': { id: 'us', currency: 'USD', locale: 'en-US', listWord: 'List' },
    'www.amazon.ca': { id: 'ca', currency: 'CAD', locale: 'en-CA', listWord: 'List' },
    'www.amazon.co.uk': { id: 'uk', currency: 'GBP', locale: 'en-GB', listWord: 'RRP' },
    'www.amazon.com.au': { id: 'au', currency: 'AUD', locale: 'en-AU', listWord: 'RRP' },
  };

  function storeFor(hostname) {
    return STORES[String(hostname || '').toLowerCase()] || null;
  }

  const formatters = new Map();

  /** Formats an amount the way the store shows it, for example $1,299.99 or £8.50. */
  function formatMoney(amount, store) {
    if (amount == null || !Number.isFinite(amount)) return '';
    const s = store || STORES['www.amazon.com'];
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

  DS.stores = { STORES, storeFor, formatMoney };
})(globalThis);
