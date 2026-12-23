// The English-language stores this version supports, and what differs between them.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  const STORES = {
    'www.amazon.com': { id: 'us', currency: 'USD', sign: '$', locale: 'en-US', listWord: 'List' },
    'www.amazon.ca': { id: 'ca', currency: 'CAD', sign: '$', locale: 'en-CA', listWord: 'List' },
    'www.amazon.co.uk': { id: 'uk', currency: 'GBP', sign: '£', locale: 'en-GB', listWord: 'RRP' },
    'www.amazon.com.au': { id: 'au', currency: 'AUD', sign: '$', locale: 'en-AU', listWord: 'RRP' },
  };

  function storeFor(hostname) {
    return STORES[String(hostname || '').toLowerCase()] || null;
  }

  DS.stores = { STORES, storeFor };
})(globalThis);
