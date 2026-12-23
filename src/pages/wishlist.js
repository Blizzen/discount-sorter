// Wishlists: badges that lead with the drop since the item was added, and a strip to order,
// filter and load the whole list.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el, MINUS, DOT } = DS;

  const MAX_REQUESTS = 40;

  const state = {
    store: null,
    controls: {},
    controller: null, // set while the rest of the list loads
  };

  function isWishlistPage(loc) {
    return /^\/(?:hz\/wishlist\/(?:ls|dl|genericItemsPage)|gp\/registry\/wishlist)(?:\/|$)/.test(
      loc.pathname,
    );
  }

  function discounted(d) {
    return (!!d.drop && d.drop.pct > 0) || (d.readable && d.total > 0);
  }

  function badgeItems(d, s) {
    const base = DS.badge.badgeItems(d, s, state.store);
    if (!d.drop || !(d.drop.pct > 0) || !d.readable) return base;
    const main = {
      type: 'drop',
      text: s.compact ? `${MINUS}${d.drop.pct}%` : `${MINUS}${d.drop.pct}% since added`,
      level: DS.price.level(d.drop.pct),
      spoken: `${d.drop.pct}% lower than when you added it`,
    };
    return [main, ...base.filter((i) => i.type !== 'none')].slice(0, 3);
  }

  function explanation(d) {
    const m = (n) => DS.badge.money(n, d, state.store);
    const parts = [];
    if (d.drop && d.drop.pct > 0) {
      const now = d.price != null ? ` It costs ${m(d.price)} now` : '';
      const saved = d.drop.saved ? `: ${m(d.drop.saved)} less (${d.drop.pct}%)` : '';
      parts.push(
        DS.badge.para(`When you added it to this list it cost ${m(d.drop.was)}.${now}${saved}.`),
      );
    }
    return parts.concat(DS.badge.explanation(d, state.store));
  }

  function openDetails(button, d) {
    const url = d.url ? new URL(d.url, location.origin).href : null;
    DS.popover.open(button, () => ({
      title:
        d.drop && d.drop.pct > 0 ? `${MINUS}${d.drop.pct}% since you added it` : DS.badge.title(d),
      body: explanation(d).concat(
        url
          ? [
              DS.badge.yearLowLine(
                d,
                state.store,
                DS.history.loadYearLow(url, state.store, d.currency),
              ),
              el(
                'p',
                null,
                el(
                  'a',
                  { href: url, className: 'ds-history-link' },
                  "Amazon's price history (on the product page)",
                ),
              ),
            ]
          : [],
      ),
    }));
  }

  function placeRow(li, row) {
    const old = li.querySelector('.ds-badges');
    if (old) old.remove();
    if (!row) return;
    const price = li.querySelector('[id^="itemPrice_"]');
    if (price && price.parentElement) price.parentElement.insertBefore(row, price);
    else {
      const name = li.querySelector('h2, h3, [id^="itemName_"]');
      if (name) name.after(row);
      else li.prepend(row);
    }
  }

  function buildStrip() {
    const c = state.controls;
    c.order = el(
      'select',
      {
        on: {
          change: () => {
            DS.settings.save({ wishlistOrder: c.order.value });
            apply();
          },
        },
      },
      el('option', { value: 'list' }, 'List order'),
      el('option', { value: 'dropPct' }, '% dropped since added'),
      (c.dropOption = el('option', { value: 'dropSaved' })),
      el('option', { value: 'pct' }, 'Current % off'),
    );
    c.only = el('input', {
      type: 'checkbox',
      on: {
        change: () => {
          DS.settings.save({ wishlistDiscountedOnly: c.only.checked });
          apply();
        },
      },
    });
    c.load = el(
      'button',
      { type: 'button', className: 'ds-button', on: { click: () => loadAll() } },
      'Load the whole list',
    );
    c.status = el('p', { className: 'ds-status', role: 'status' });
    c.area = el('div', { className: 'ds-scan-area' });
    return el(
      'section',
      { className: 'ds-ui ds-strip ds-wishlist-strip', 'aria-label': 'Discount Sorter' },
      el(
        'div',
        { className: 'ds-strip-head' },
        el('span', { className: 'ds-brand' }, 'Discount Sorter'),
        c.status,
      ),
      el(
        'div',
        { className: 'ds-strip-body' },
        el(
          'div',
          { className: 'ds-row' },
          el('label', { className: 'ds-field' }, 'Order this list ', c.order),
          el('label', { className: 'ds-check' }, c.only, ' Discounted only'),
          c.load,
        ),
        c.area,
      ),
    );
  }

  /** The label names the currency of the first item with a price: Amazon shows only one. */
  function showCurrency(items) {
    const first = items.find((i) => i.data.readable);
    const mark = DS.money.markOf(state.store, first && first.data.currency);
    const text = `${mark || 'Amount'} dropped since added`;
    const option = state.controls.dropOption;
    if (option.textContent !== text) option.textContent = text;
  }

  function sync(s) {
    state.controls.order.value = s.wishlistOrder;
    state.controls.only.checked = s.wishlistDiscountedOnly;
  }

  function filter(items, s) {
    showCurrency(items);
    for (const item of items) {
      item.el.classList.toggle('ds-hidden', s.wishlistDiscountedOnly && !discounted(item.data));
    }
  }

  function statusText(items) {
    let count = 0;
    let best = 0;
    for (const { data } of items) {
      if (discounted(data)) count += 1;
      if (data.drop && data.drop.pct > best) best = data.drop.pct;
    }
    const readable = items.filter((i) => i.data.readable).length;
    if (!items.length) return 'No items to sort yet.';
    if (!readable) return 'Could not read the prices on this list.';
    const parts = [`${items.length} items`, `${count} discounted`];
    if (best) parts.push(`biggest drop ${MINUS}${best}%`);
    return parts.join(` ${DOT} `);
  }

  const list = DS.list.create({
    listSel: '#g-items',
    itemSel: DS.card.WISHLIST_ITEM_SEL,
    setting: 'wishlistOrder',
    ownOrder: 'list',
    read: (li) => DS.card.readWishlistItem(li, state.store),
    key: (d) => DS.badge.factsKey(d) + JSON.stringify(d.drop),
    buildRow: (d, s) => DS.badge.rowFromItems(badgeItems(d, s), (b) => openDetails(b, d)),
    placeRow,
    buildStrip,
    placeStrip: (strip, ul) => ul.before(strip),
    sync,
    filter,
    status: statusText,
    stop: () => state.controller && state.controller.abort(),
  });

  function apply() {
    list.apply();
  }

  // Load the whole list, one request at a time, the way Amazon loads more when you scroll.
  const MORE_SEL = 'input.showMoreUrl, input[name="showMoreUrl"]';
  const END_SEL = '#endOfListMarker';

  /** The address of the next items, or null at the end of the list. */
  function moreUrl() {
    if (document.querySelector(END_SEL)) return null;
    const last = [...document.querySelectorAll(MORE_SEL)].pop();
    return last && last.value ? last.value : null;
  }

  /** Adds the items of a loaded page. Returns how many are new. */
  function addItems(ul, doc) {
    const have = new Set(list.itemsOf(ul).map((li) => li.getAttribute('data-itemid')));
    let count = 0;
    for (const li of doc.querySelectorAll(DS.card.WISHLIST_ITEM_SEL)) {
      if (have.has(li.getAttribute('data-itemid'))) continue;
      ul.append(DS.makeInert(document.importNode(li, true)));
      count += 1;
    }
    const next = doc.querySelector(MORE_SEL);
    for (const old of document.querySelectorAll(MORE_SEL)) {
      if (next) old.value = next.value;
      else old.remove();
    }
    if (doc.querySelector(END_SEL) && !document.querySelector(END_SEL)) {
      ul.after(el('div', { id: END_SEL.slice(1) }));
    }
    return count;
  }

  async function loadAll() {
    const ul = list.find();
    if (state.controller || !ul) return;
    const run = new AbortController();
    state.controller = run;
    const c = state.controls;
    c.load.disabled = true;
    const line = DS.loader.progress(c.area, () => run.abort());
    line.say('Loading more items…');
    let added = 0;
    let reason = await DS.loader.pages({
      max: MAX_REQUESTS,
      signal: run.signal,
      still: () => (list.find() || ul) === ul,
      next: moreUrl,
      // A page with none of these is an error page, not the end of the list.
      needs: [DS.card.WISHLIST_ITEM_SEL, MORE_SEL, END_SEL].join(','),
      add: (doc) => {
        const count = addItems(ul, doc);
        added += count;
        line.say(`Loading more items… ${added} added so far.`);
        apply();
        return count && moreUrl() ? null : 'done';
      },
    });
    // The request limit was reached, or a page added nothing, while Amazon still offers more.
    if (reason === 'done' && moreUrl()) reason = 'more';
    state.controller = null;
    const total = list.itemsOf(list.find() || ul).length;
    const stopped = `Stopped. ${total} items loaded.`;
    const failed = `More items could not be loaded. ${total} items loaded.`;
    const messages = {
      done: `Loaded the whole list: ${total} items.`,
      more: `${total} items loaded. More remain: select Load the whole list again to load more.`,
      cancelled: stopped,
      moved: stopped,
      captcha: `Amazon asked for a captcha check, so loading stopped. ${total} items loaded.`,
      signin: `Amazon asked you to sign in, so loading stopped. ${total} items loaded.`,
      error: failed,
      unreadable: failed,
    };
    c.load.disabled = reason === 'done';
    line.end(messages[reason], c.load);
    apply();
  }

  function start(store) {
    state.store = store;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', list.start, { once: true });
    } else {
      list.start();
    }
  }

  DS.wishlist = { isWishlistPage, start, apply, loadAll };
})(globalThis);
