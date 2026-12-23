// Wishlists: badges that lead with the drop since the item was added, and a strip to order,
// filter and load the whole list.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el, MINUS, DOT } = DS;

  const MAX_REQUESTS = 40;

  const state = {
    store: null,
    data: new WeakMap(),
    shown: [], // the items as the last apply() left them
    list: null, // the list that apply() last put in order, and that order
    order: null,
    strip: null,
    controls: {},
    observer: null,
    loading: false,
    controller: null,
    lastStatus: '',
  };

  function isWishlistPage(loc) {
    return /^\/(?:hz\/wishlist\/(?:ls|dl|genericItemsPage)|gp\/registry\/wishlist)(?:\/|$)/.test(
      loc.pathname,
    );
  }

  function list() {
    return document.querySelector('#g-items');
  }

  function itemsOf(ul) {
    return [...ul.children].filter((c) => c.matches(DS.card.WISHLIST_ITEM_SEL));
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

  function processItem(li, s) {
    let entry = state.data.get(li);
    if (!entry) {
      entry = { d: DS.card.readWishlistItem(li, state.store), compact: null };
      state.data.set(li, entry);
    }
    if (!li.querySelector('.ds-badges') || entry.compact !== s.compact) {
      const d = entry.d;
      placeRow(
        li,
        DS.badge.rowFromItems(badgeItems(d, s), (b) => openDetails(b, d)),
      );
      entry.compact = s.compact;
    }
    return entry.d;
  }

  const KEYS = {
    dropPct: (d) => -((d.drop && d.drop.pct) || 0),
    dropSaved: (d) => -((d.drop && d.drop.saved) || 0),
    pct: (d) => -d.total,
  };

  function sortItems(items, order) {
    const key = KEYS[order];
    // Amounts in another currency than most items have cannot be compared, so they come after.
    const fits = order === 'dropSaved' ? DS.money.comparable(items.map((i) => i.data)) : () => true;
    return [...items].sort((a, b) => {
      if (key) {
        if (a.data.readable !== b.data.readable) return a.data.readable ? -1 : 1;
        const fa = fits(a.data);
        if (fa !== fits(b.data)) return fa ? -1 : 1;
        if (!fa) return a.index - b.index;
        const diff = key(a.data) - key(b.data);
        if (diff) return diff;
      }
      return a.index - b.index;
    });
  }

  // Only the items in items move, into the slots they held; any other item stays where it is.
  function reorder(ul, items, order) {
    const children = [...ul.children];
    const moving = new Set(items.map((i) => i.el));
    const sorted = sortItems(items, order).map((i) => i.el);
    let i = 0;
    const desired = children.map((c) => (moving.has(c) ? sorted[i++] : c));
    DS.arrange(ul, desired);
  }

  function numberItems(ul, lis) {
    // Numbered items in another list element are a copy of the list that was there.
    const known = state.list === ul || lis.some((li) => li.dataset.dsOrder);
    DS.order.number(lis, known && state.order !== 'list', state.shown);
    state.list = ul;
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

  /** The label names the currency of the items. */
  function showCurrency(items) {
    const currency = DS.money.mostUsed(items.map((i) => i.data));
    const text = `${DS.money.markOf(state.store, currency) || 'Amount'} dropped since added`;
    const option = state.controls.dropOption;
    if (option.textContent !== text) option.textContent = text;
  }

  function placeStrip(ul) {
    if (state.strip && state.strip.isConnected) return;
    if (!state.strip) state.strip = buildStrip();
    ul.parentElement.insertBefore(state.strip, ul);
  }

  function setStatus(items) {
    let count = 0;
    let best = 0;
    for (const { data } of items) {
      if (discounted(data)) count += 1;
      if (data.drop && data.drop.pct > best) best = data.drop.pct;
    }
    const readable = items.filter((i) => i.data.readable).length;
    let text;
    if (!items.length) text = 'No items to sort yet.';
    else if (!readable) text = 'Could not read the prices on this list.';
    else {
      const parts = [`${items.length} items`, `${count} discounted`];
      if (best) parts.push(`biggest drop ${MINUS}${best}%`);
      text = parts.join(` ${DOT} `);
    }
    if (text !== state.lastStatus) {
      state.lastStatus = text;
      state.controls.status.textContent = text;
    }
  }

  // Remove everything this extension added, for when it is switched off.
  function cleanup() {
    if (state.controller) state.controller.abort();
    if (state.strip) state.strip.remove();
    // Amazon can have taken the list out of the page for a moment.
    const ul = list() || state.list;
    if (state.list) {
      const lis = itemsOf(ul);
      numberItems(ul, lis);
      const items = lis.map((li) => ({ el: li, index: Number(li.dataset.dsOrder) }));
      reorder(ul, items, 'list');
    }
    for (const { el: li } of state.shown) delete li.dataset.dsOrder;
    for (const root of [document, ...(ul ? [ul] : []), ...state.shown.map((i) => i.el)]) {
      for (const n of root.querySelectorAll('.ds-badges')) n.remove();
      for (const n of root.querySelectorAll('.ds-hidden')) n.classList.remove('ds-hidden');
      for (const n of root.querySelectorAll('[data-ds-order]')) delete n.dataset.dsOrder;
    }
    state.list = null;
    state.order = null;
    state.shown = [];
    // Amazon's changes are not seen from here on, so everything is read again when switched on.
    state.data = new WeakMap();
    DS.popover.close(false);
  }

  function apply() {
    pause();
    const s = DS.settings.get();
    if (!s.enabled) {
      // The page is not watched at all; switching on calls apply() again.
      cleanup();
      return;
    }
    try {
      const ul = list();
      if (!ul) return;
      placeStrip(ul);
      state.controls.order.value = s.wishlistOrder;
      state.controls.only.checked = s.wishlistDiscountedOnly;
      const items = [];
      const lis = itemsOf(ul);
      numberItems(ul, lis);
      for (const li of lis) {
        const d = DS.safely(() => processItem(li, s), null);
        if (d) items.push({ el: li, data: d, index: Number(li.dataset.dsOrder) });
      }
      showCurrency(items);
      for (const item of items) {
        item.el.classList.toggle('ds-hidden', s.wishlistDiscountedOnly && !discounted(item.data));
      }
      reorder(ul, items, s.wishlistOrder);
      state.order = s.wishlistOrder;
      state.shown = DS.order.shown(itemsOf(ul));
      setStatus(items);
    } finally {
      resume();
    }
  }

  // Load the whole list, one request at a time, the way Amazon loads more when you scroll.
  function moreUrl() {
    const inputs = document.querySelectorAll('input.showMoreUrl, input[name="showMoreUrl"]');
    const last = inputs[inputs.length - 1];
    return last && last.value ? last.value : null;
  }

  function show(...nodes) {
    state.controls.area.textContent = '';
    state.controls.area.append(...nodes);
  }

  async function loadAll() {
    if (state.loading) return;
    const ul = list();
    if (!ul) return;
    state.loading = true;
    state.controller = new AbortController();
    const signal = state.controller.signal;
    const c = state.controls;
    c.load.disabled = true;
    const cancel = el(
      'button',
      { type: 'button', className: 'ds-button', on: { click: () => state.controller.abort() } },
      'Cancel',
    );
    const line = el('p', { role: 'status' }, 'Loading more items…');
    show(el('div', { className: 'ds-progress' }, line, cancel));
    cancel.focus();
    let reason = 'done';
    let added = 0;
    try {
      for (let i = 0; i < MAX_REQUESTS; i++) {
        const url = moreUrl();
        if (document.querySelector('#endOfListMarker') || !url) break;
        if (i > 0) await DS.sleep(1000 + Math.random() * 2000, signal);
        const res = await DS.env.fetchSameOrigin(url, { signal });
        signal.throwIfAborted();
        if (list() && list() !== ul) {
          reason = 'cancelled';
          break;
        }
        const doc = DS.env.parseHtml(res.text);
        const blocked = DS.history.blockedReason(doc, res.url);
        if (blocked) {
          reason = blocked;
          break;
        }
        if (!res.ok) {
          reason = 'error';
          break;
        }
        const have = new Set(itemsOf(ul).map((li) => li.getAttribute('data-itemid')));
        let count = 0;
        for (const li of doc.querySelectorAll(DS.card.WISHLIST_ITEM_SEL)) {
          if (have.has(li.getAttribute('data-itemid'))) continue;
          const node = DS.makeInert(document.importNode(li, true));
          ul.append(node);
          count += 1;
        }
        added += count;
        line.textContent = `Loading more items… ${added} added so far.`;
        const next = doc.querySelector('input.showMoreUrl, input[name="showMoreUrl"]');
        for (const old of document.querySelectorAll(
          'input.showMoreUrl, input[name="showMoreUrl"]',
        )) {
          if (next) old.value = next.value;
          else old.remove();
        }
        if (doc.querySelector('#endOfListMarker') && !document.querySelector('#endOfListMarker')) {
          ul.after(el('div', { id: 'endOfListMarker' }));
        }
        apply();
        if (!count) break;
      }
      // The request limit was reached, or a page added nothing, while Amazon still offers more.
      if (reason === 'done' && moreUrl() && !document.querySelector('#endOfListMarker')) {
        reason = 'more';
      }
    } catch (err) {
      reason = err && err.name === 'AbortError' ? 'cancelled' : 'error';
    }
    state.loading = false;
    state.controller = null;
    const total = itemsOf(list() || ul).length;
    const messages = {
      done: `Loaded the whole list: ${total} items.`,
      more: `${total} items loaded. More remain: select Load the whole list again to load more.`,
      cancelled: `Stopped. ${total} items loaded.`,
      captcha: `Amazon asked for a captcha check, so loading stopped. ${total} items loaded.`,
      signin: `Amazon asked you to sign in, so loading stopped. ${total} items loaded.`,
      error: `More items could not be loaded. ${total} items loaded.`,
    };
    const onCancel = document.activeElement === cancel;
    show(el('p', { role: 'status', className: 'ds-scan-note' }, messages[reason]));
    c.load.disabled = reason === 'done';
    if (onCancel && !c.load.disabled) c.load.focus({ preventScroll: true });
    apply();
  }

  const schedule = DS.debounce(() => DS.safely(apply), 150);

  function pause() {
    if (state.observer) state.observer.disconnect();
  }

  function resume() {
    if (state.observer && document.body) {
      state.observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  function start(store) {
    state.store = store;
    state.observer = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (
            n.nodeType === 1 &&
            !n.classList.contains('ds-ui') &&
            (n.matches(DS.card.WISHLIST_ITEM_SEL) ||
              n.querySelector(DS.card.WISHLIST_ITEM_SEL) ||
              n.id === 'g-items')
          ) {
            schedule();
            return;
          }
        }
      }
      if (state.strip && !state.strip.isConnected && list()) schedule();
    });
    DS.settings.onChange(() => apply());
    const go = () => {
      if (DS.settings.get().enabled) resume();
      apply();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', go, { once: true });
    } else {
      go();
    }
  }

  DS.wishlist = { isWishlistPage, start, apply, loadAll, sortItems, discounted };
})(globalThis);
