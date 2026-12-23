// The English-language stores this version supports, and what differs between them.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  // prefixes: letters that can stand before the sign of the store's own currency, as in "CDN$ 5".
  const STORES = {
    'www.amazon.com': {
      id: 'us',
      currency: 'USD',
      sign: '$',
      prefixes: ['US'],
      locale: 'en-US',
      listWord: 'List',
    },
    'www.amazon.ca': {
      id: 'ca',
      currency: 'CAD',
      sign: '$',
      prefixes: ['CDN', 'CA', 'C'],
      locale: 'en-CA',
      listWord: 'List',
    },
    'www.amazon.co.uk': {
      id: 'uk',
      currency: 'GBP',
      sign: '£',
      prefixes: [],
      locale: 'en-GB',
      listWord: 'RRP',
    },
    'www.amazon.com.au': {
      id: 'au',
      currency: 'AUD',
      sign: '$',
      prefixes: ['AU', 'A'],
      locale: 'en-AU',
      listWord: 'RRP',
    },
  };

  function storeFor(hostname) {
    return STORES[String(hostname || '').toLowerCase()] || null;
  }

  DS.stores = { STORES, storeFor };
})(globalThis);
