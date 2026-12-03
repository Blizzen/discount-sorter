// Starts the right part for the page: search results, a product page or a wishlist.
(function (root) {
  'use strict';
  const DS = root.DS;

  async function main() {
    const store = DS.stores.storeFor(location.hostname);
    if (!store || window.top !== window) return;
    DS.store = store;
    DS.env.injectStyles();
    await DS.settings.load();
    DS.settings.watch();
    if (DS.search.isSearchPage(location)) DS.search.start(store);
    else if (DS.product && DS.product.isProductPage(location)) DS.product.start(store);
    else if (DS.wishlist && DS.wishlist.isWishlistPage(location)) DS.wishlist.start(store);
  }

  main().catch(() => {
    // A page that cannot be read is left as Amazon made it.
  });
})(globalThis);
