// The English-language stores this version supports, and what differs between them.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  // marks: how the store's own currency can be written, first its usual sign.
  const STORES = {
    'www.amazon.com': {
      id: 'us',
      currency: 'USD',
      marks: ['$', 'US$', 'USD'],
      locale: 'en-US',
      listWord: 'List',
    },
    'www.amazon.ca': {
      id: 'ca',
      currency: 'CAD',
      marks: ['$', 'CA$', 'CDN$', 'C$', 'CAD'],
      locale: 'en-CA',
      listWord: 'List',
    },
    'www.amazon.co.uk': {
      id: 'uk',
      currency: 'GBP',
      marks: ['£', 'GBP'],
      locale: 'en-GB',
      listWord: 'RRP',
    },
    'www.amazon.com.au': {
      id: 'au',
      currency: 'AUD',
      marks: ['$', 'AU$', 'A$', 'AUD'],
      locale: 'en-AU',
      listWord: 'RRP',
    },
  };

  function storeFor(hostname) {
    return STORES[String(hostname || '').toLowerCase()] || null;
  }

  DS.stores = { STORES, storeFor };
})(globalThis);
