// Search results: badges on each card, the control strip, ordering and filters.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el, MINUS, DOT } = DS;

  const SLOT_SEL = '.s-main-slot';
  const PROMO_TEXT =
    /^(Sponsored|Editorial recommendations|Top rated from our brands|Amazon brands|Brands related to your search|Featured from our brands|Related brands|Shop by brand)\b/i;
  // A badge that the page removes this often, each time this soon, is not put back again.
  const MAX_REPEATS = 10;
  const QUICK_MS = 800;
  const PAGER_SEL = '.s-pagination-strip, .s-pagination-container, a.s-pagination-next';

  const state = {
    store: null,
    data: new WeakMap(),
    stale: new Set(), // cards that Amazon changed since they were read
    shown: [], // the cards as the last apply() left them
    search: null, // the search of the last apply(), as DS.scan.here() gives it
    slot: null, // the list that apply() last put in order, and that order
    order: null,
    observer: null,
    strip: null,
    controls: {},
    numbers: {}, // the numbers the boxes stand for
    typing: null, // the box with a number that is not saved yet
    lastStatus: '',
    started: false,
  };

  function isSearchPage(loc) {
    return /^\/s(?:\/|$)/.test(loc.pathname);
  }

  function slot() {
    return document.querySelector(SLOT_SEL);
  }

  function cardsOf(s) {
    return [...s.children].filter((c) => c.matches(DS.card.CARD_SEL));
  }

  function isPromoWidget(node) {
    if (node.matches(DS.card.CARD_SEL) || node.classList.contains('ds-ui')) return false;
    if (node.querySelector(PAGER_SEL)) return false;
    if (node.classList.contains('AdHolder')) return true;
    const type = node.getAttribute('data-component-type') || '';
    if (/sponsored|sbv-video|ads?-/i.test(type)) return true;
    if (node.querySelector(DS.card.SPONSORED_SEL)) return true;
    for (const h of node.querySelectorAll('h2, h3, .a-carousel-heading, span.a-size-medium-plus')) {
      if (PROMO_TEXT.test(DS.normalize(h.textContent))) return true;
    }
    return false;
  }

  // Cards
  function openDetails(button, d) {
    const store = state.store;
    const url = d.url ? new URL(d.url, location.origin).href : null;
    DS.popover.open(button, () => ({
      title: DS.badge.title(d),
      body: DS.badge.explanation(d, store, {
        yearLow: url ? DS.history.loadYearLow(url) : null,
        historyUrl: url,
      }),
    }));
  }

  /** The facts of a card, read once, and again only when Amazon changes the card. */
  function entryFor(card) {
    const complete = document.readyState !== 'loading' || !!card.nextElementSibling;
    let entry = state.data.get(card);
    if (entry && (entry.complete || !complete) && !state.stale.has(card)) return entry;
    const d = DS.card.readSearchCard(card, state.store);
    const key = DS.badge.factsKey(d);
    if (entry && entry.key === key) entry.complete = complete;
    else entry = { d, key, complete, compact: null, placedAt: 0, repeats: 0, gaveUp: false };
    state.data.set(card, entry);
    state.stale.delete(card);
    return entry;
  }

  function isSponsored(card) {
    const entry = state.data.get(card);
    return entry ? entry.d.sponsored : DS.card.isSponsored(card);
  }

  /**
   * Whether to put back a badge that is gone. If the page takes it away each time at once, this
   * stops after a while, until the page has left the badge alone for a moment.
   */
  function mayPutBack(entry) {
    const quick = Date.now() - entry.placedAt < QUICK_MS;
    if (!quick && !entry.gaveUp) entry.repeats = 0;
    entry.gaveUp = quick && entry.repeats >= MAX_REPEATS;
    if (!entry.gaveUp) entry.repeats += 1;
    else if (!entry.retry) {
      // The page may be done by then without changing the card again.
      entry.wait = Math.min((entry.wait || 1000) * 2, 60000);
      entry.retry = setTimeout(() => {
        entry.retry = null;
        schedule();
      }, entry.wait);
    }
    return !entry.gaveUp;
  }

  function processCard(card, s) {
    const entry = entryFor(card);
    const row = card.querySelector('.ds-badges');
    if (entry.compact !== s.compact || (!row && mayPutBack(entry))) {
      const d = entry.d;
      if (card.dataset.dsPage && DS.scan) DS.scan.addTag(card);
      DS.badge.placeRow(
        card,
        DS.badge.buildRow(d, s, state.store, (b) => openDetails(b, d)),
      );
      entry.compact = s.compact;
      entry.placedAt = Date.now();
    }
    return entry.d;
  }

  function markOutside(card, outside) {
    const row = card.querySelector(':scope .ds-badges');
    if (!row) return;
    let note = row.querySelector('.ds-outside');
    if (outside && !note) {
      row.append(el('span', { className: 'ds-sr ds-outside' }, 'Outside your filters'));
    } else if (!outside && note) {
      note.remove();
    }
  }

  // Only the cards in items move, into the slots they held; any other card stays where it is.
  function reorder(s, items, order) {
    const children = [...s.children];
    const moving = new Set(items.map((i) => i.el));
    const sorted = DS.order.sortItems(items, order).map((i) => i.el);
    let i = 0;
    const desired = children.map((c) => (moving.has(c) ? sorted[i++] : c));
    DS.arrange(s, desired);
  }

  // Control strip
  function amazonDiscountLinks() {
    const out = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('#s-refinements a[href], #filters a[href]')) {
      const text = DS.normalize(a.textContent);
      const m = text.match(/^(\d{1,2})\s*%\s*off or more$/i);
      if (!m || seen.has(m[1])) continue;
      seen.add(m[1]);
      out.push({ pct: Number(m[1]), text, href: a.href });
    }
    return out.sort((a, b) => a.pct - b.pct);
  }

  /** Amazon's "All Discounts" refinement, offered when the page has no "% off or more" links. */
  function amazonAllDiscountsLink() {
    for (const a of document.querySelectorAll('#s-refinements a[href], #filters a[href]')) {
      if (/^all discounts$/i.test(DS.normalize(a.textContent))) return a.href;
    }
    return null;
  }

  function checkbox(key, label) {
    const input = el('input', {
      type: 'checkbox',
      on: {
        change: () => {
          DS.settings.save({ [key]: input.checked });
          apply();
        },
      },
    });
    state.controls[key] = input;
    return el('label', { className: 'ds-check' }, input, ' ', label);
  }

  /** Shows the number in use, which can differ from the one typed, such as 95 for 200. */
  function showNumber(key) {
    const number = DS.settings.get()[key];
    state.numbers[key] = number;
    state.controls[key].value = number || '';
  }

  /**
   * A held arrow key changes the box many times a second, and a browser allows about 120 writes a
   * minute. So the number is saved once it settles, or at once when the box loses focus.
   */
  function numberInput(key, attrs) {
    const input = el('input', { type: 'number', inputmode: 'decimal', ...attrs });
    let timer = null;
    let entered = false;
    let refused = false; // the last number did not reach storage, so the same one is sent again
    const commit = () => {
      clearTimeout(timer);
      if (state.typing !== input) return;
      state.typing = null;
      const number = input.value === '' ? 0 : Number(input.value);
      const changed = DS.settings.sanitize({ [key]: number })[key] !== DS.settings.get()[key];
      if (changed || refused) {
        DS.settings.save({ [key]: number }).then((taken) => {
          refused = !taken;
        });
      }
      if (entered) showNumber(key);
      else state.numbers[key] = DS.settings.get()[key];
      if (changed) apply();
    };
    const wait = (event) => {
      entered = event.type === 'change';
      state.typing = input;
      clearTimeout(timer);
      timer = setTimeout(commit, 400);
    };
    input.addEventListener('input', wait);
    input.addEventListener('change', wait);
    input.addEventListener('blur', () => {
      entered = true;
      commit();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      entered = true;
      commit();
    });
    // The page can be left before the time is up. Firefox 140 may no longer take a save here.
    window.addEventListener('pagehide', commit);
    state.controls[key] = input;
    return input;
  }

  function buildStrip() {
    const s = DS.settings.get();
    const bodyId = DS.uid('strip-body');
    const moreId = DS.uid('more');
    const c = state.controls;

    c.order = el(
      'select',
      {
        on: {
          change: () => {
            DS.settings.save({ order: c.order.value });
            apply();
          },
        },
      },
      el('option', { value: 'amazon' }, "Amazon's order"),
      el('option', { value: 'pct' }, '% off'),
      el('option', { value: 'saved' }, `${currencySign()} saved`),
      el('option', { value: 'price' }, 'Price after coupon'),
    );

    const minPct = numberInput('minPct', { min: '0', max: '95', step: '5', className: 'ds-num' });
    const minSaved = numberInput('minSaved', { min: '0', step: '1', className: 'ds-num' });

    c.scan = el(
      'button',
      { type: 'button', className: 'ds-button', on: { click: () => DS.scan && DS.scan.start() } },
      'Add next 3 pages',
    );

    // Plain links, so choosing one is a deliberate step: nothing leaves the page on focus or
    // arrow keys.
    const links = amazonDiscountLinks();
    let amazonFilter = null;
    if (links.length) {
      const labelId = DS.uid('amazon-filter');
      amazonFilter = el(
        'span',
        { className: 'ds-field ds-amazon-filter', role: 'group', 'aria-labelledby': labelId },
        el('span', { id: labelId }, "Amazon's % off filter:"),
        links.map((l) => el('a', { href: l.href, className: 'ds-link' }, `${l.pct}% or more`)),
      );
    } else {
      const allDiscounts = amazonAllDiscountsLink();
      if (allDiscounts) {
        amazonFilter = el(
          'a',
          { href: allDiscounts, className: 'ds-link ds-amazon-filter' },
          "Amazon's discount filter: All Discounts",
        );
      }
    }

    c.more = el(
      'button',
      {
        type: 'button',
        className: 'ds-button ds-disclosure',
        'aria-expanded': String(s.moreOpen),
        'aria-controls': moreId,
        on: {
          click: () => {
            DS.settings.save({ moreOpen: !DS.settings.get().moreOpen });
            syncControls();
          },
        },
      },
      'More filters',
    );

    c.moreBody = el(
      'div',
      { id: moreId, className: 'ds-row ds-more', role: 'group', 'aria-label': 'More filters' },
      el('label', { className: 'ds-field' }, `Saved at least ${currencySign()}`, minSaved),
      checkbox('couponsOnly', 'Coupons only'),
      checkbox('dealsOnly', 'Deals only'),
      checkbox('dim', 'Dim instead of hide'),
    );

    c.status = el('p', { className: 'ds-status', role: 'status' });
    c.back = el(
      'button',
      {
        type: 'button',
        className: 'ds-link',
        on: {
          click: () => {
            DS.settings.save({ order: 'amazon' });
            apply();
            c.order.focus();
          },
        },
      },
      "Back to Amazon's order",
    );
    c.collapse = el('button', {
      type: 'button',
      className: 'ds-button ds-collapse',
      'aria-controls': bodyId,
      on: {
        click: () => {
          DS.settings.save({ collapsed: !DS.settings.get().collapsed });
          syncControls();
        },
      },
    });
    c.scanArea = el('div', { className: 'ds-scan-area' });
    c.tip = el(
      'div',
      { className: 'ds-tip', role: 'note' },
      el(
        'p',
        null,
        'Tip: select a % badge to see how it was worked out, with any coupon and the 1-year low. Your choices here are remembered.',
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'ds-button',
          on: {
            click: () => {
              DS.settings.save({ tipSeen: true });
              syncControls();
              c.order.focus();
            },
          },
        },
        'Got it',
      ),
    );

    c.body = el(
      'div',
      { id: bodyId, className: 'ds-strip-body' },
      el(
        'div',
        { className: 'ds-row' },
        el('label', { className: 'ds-field' }, 'Order these results ', c.order),
        el('label', { className: 'ds-field' }, 'At least ', minPct, '% off'),
        checkbox('hideSponsored', 'Hide sponsored'),
        c.scan,
        amazonFilter,
        c.more,
      ),
      c.moreBody,
      c.scanArea,
      c.tip,
    );

    return el(
      'section',
      { className: 'ds-ui ds-strip', 'aria-label': 'Discount Sorter' },
      el(
        'div',
        { className: 'ds-strip-head' },
        el('span', { className: 'ds-brand' }, 'Discount Sorter'),
        c.status,
        c.back,
        c.collapse,
      ),
      c.body,
    );
  }

  function currencySign() {
    return state.store && state.store.currency === 'GBP' ? '£' : '$';
  }

  function syncControls() {
    const s = DS.settings.get();
    const c = state.controls;
    if (!c.order) return;
    c.order.value = s.order;
    for (const key of ['minPct', 'minSaved']) {
      // A number being typed stays. One in a box with focus stays until it is changed elsewhere.
      if (state.typing === c[key]) continue;
      if (document.activeElement !== c[key] || s[key] !== state.numbers[key]) showNumber(key);
    }
    for (const key of ['hideSponsored', 'couponsOnly', 'dealsOnly', 'dim']) c[key].checked = s[key];
    c.moreBody.hidden = !s.moreOpen;
    c.more.setAttribute('aria-expanded', String(s.moreOpen));
    c.body.hidden = s.collapsed;
    c.collapse.setAttribute('aria-expanded', String(!s.collapsed));
    c.collapse.textContent = s.collapsed ? 'Show controls' : 'Hide controls';
    c.back.hidden = s.order === 'amazon';
    c.tip.hidden = s.tipSeen;
    if (DS.scan) DS.scan.check();
  }

  function placeStrip(s) {
    if (state.strip && state.strip.isConnected) return;
    if (!state.strip) state.strip = buildStrip();
    const bar = document.querySelector('[data-component-type="s-result-info-bar"]');
    if (bar && bar.parentElement) bar.after(state.strip);
    else s.before(state.strip);
  }

  function statusText(items, s) {
    const sum = DS.order.summarize(items, s);
    if (!sum.total) return 'No results to sort on this page yet.';
    if (!sum.readable) return 'Could not read the prices on this page.';
    const scanned = items.some((i) => i.el.dataset.dsPage);
    const parts = [`${sum.total} results ${scanned ? 'loaded' : 'on this page'}`];
    if (s.hideSponsored) parts.push(`${sum.sponsored} sponsored hidden`);
    if (DS.order.filtersActive(s)) {
      parts.push(`${sum.filtered} ${s.dim ? 'dimmed' : 'hidden'} by filters`);
    }
    if (sum.best > 0) parts.push(`best deal ${MINUS}${sum.best}%`);
    return parts.join(` ${DOT} `);
  }

  function setStatus(text) {
    if (text === state.lastStatus) return;
    state.lastStatus = text;
    state.controls.status.textContent = text;
  }

  // Remove everything this extension added, for when it is switched off.
  function cleanup() {
    if (DS.scan) DS.scan.cancel();
    if (state.strip) state.strip.remove();
    // Amazon can have taken the list out of the page for a moment.
    const s = slot() || state.slot;
    if (state.slot) {
      const cards = cardsOf(s);
      numberCards(s, cards);
      const items = cards.map((c) => ({ el: c, index: Number(c.dataset.dsOrder) }));
      reorder(s, items, 'amazon');
    }
    for (const root of s ? [document, s] : [document]) {
      for (const n of root.querySelectorAll('.ds-badges, .ds-page-tag')) n.remove();
      for (const n of root.querySelectorAll('.ds-hidden, .ds-dimmed')) {
        n.classList.remove('ds-hidden', 'ds-dimmed');
      }
      for (const n of root.querySelectorAll('[data-ds-order]')) delete n.dataset.dsOrder;
    }
    state.slot = null;
    state.order = null;
    state.shown = [];
    // Amazon's changes are not seen from here on, so everything is read again when switched on.
    state.data = new WeakMap();
    DS.popover.close(false);
  }

  function numberCards(s, cards) {
    // Numbered cards in another list element are a copy of the list that was there.
    const known = state.slot === s || cards.some((c) => c.dataset.dsOrder);
    const search = DS.scan.here();
    const shown = search === state.search ? state.shown : [];
    state.search = search;
    DS.order.number(cards, known && state.order !== 'amazon', shown);
    state.slot = s;
  }

  function apply() {
    pause();
    const settings = DS.settings.get();
    if (!settings.enabled) {
      // The page is not watched at all; switching on calls apply() again.
      cleanup();
      return;
    }
    try {
      const s = slot();
      if (!s) return;
      placeStrip(s);
      syncControls();
      const items = [];
      const cards = cardsOf(s);
      numberCards(s, cards);
      for (const card of cards) {
        const d = DS.safely(() => processCard(card, settings), null);
        if (d) items.push({ el: card, data: d, index: Number(card.dataset.dsOrder) });
      }
      for (const item of items) {
        const v = DS.order.verdict(item.data, settings);
        const hide = v === 'sponsored' || (v === 'filtered' && !settings.dim);
        item.el.classList.toggle('ds-hidden', hide);
        item.el.classList.toggle('ds-dimmed', v === 'filtered' && settings.dim);
        markOutside(item.el, v === 'filtered' && settings.dim);
      }
      for (const child of s.children) {
        if (child.matches(DS.card.CARD_SEL)) continue;
        child.classList.toggle('ds-hidden', settings.hideSponsored && isPromoWidget(child));
      }
      reorder(s, items, settings.order);
      state.order = settings.order;
      state.shown = DS.order.shown(cardsOf(s));
      state.stale.clear();
      setStatus(statusText(items, settings));
    } finally {
      resume();
    }
  }

  // Watching for Amazon's own re-renders
  const schedule = DS.debounce(() => DS.safely(apply), 120);

  // Amazon also changes things inside a card, such as a photo or the price of another color.
  // The whole page is gone over again only when that changed what the badge shows.
  const checkStale = DS.debounce(
    () => {
      const cards = [...state.stale].filter((c) => c.isConnected);
      const changed = (card) => {
        const before = state.data.get(card);
        const entry = DS.safely(() => entryFor(card), null);
        return entry !== before || (entry && entry.d.readable && !card.querySelector('.ds-badges'));
      };
      if (cards.filter(changed).length) DS.safely(apply);
      else state.stale.clear();
    },
    120,
    1000,
  );

  function markStale(records) {
    let found = false;
    for (const r of records) {
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      const card = target && target.closest(DS.card.CARD_SEL);
      if (!card || !state.data.has(card)) continue;
      state.stale.add(card);
      found = true;
    }
    return found;
  }

  function relevant(node) {
    if (node.nodeType !== 1 || node.classList.contains('ds-ui')) return false;
    return (
      node.matches(DS.card.CARD_SEL) ||
      node.matches(SLOT_SEL) ||
      !!node.querySelector(SLOT_SEL + ',' + DS.card.CARD_SEL)
    );
  }

  function onMutations(records) {
    if (markStale(records)) checkStale();
    if (state.strip && !state.strip.isConnected && slot()) {
      schedule();
      return;
    }
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (relevant(n)) {
          schedule();
          return;
        }
      }
    }
  }

  function pause() {
    if (!state.observer) return;
    markStale(state.observer.takeRecords());
    state.observer.disconnect();
  }

  function resume() {
    if (!state.observer) return;
    state.observer.observe(document.documentElement, { childList: true, subtree: true });
    // Inside the list, Amazon can also change the text of a price, or show another one that was
    // there but hidden. A new list element is watched from the apply() that its arrival causes.
    const s = slot();
    if (s) {
      state.observer.observe(s, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
      });
    }
  }

  function start(store) {
    if (state.started) return;
    state.started = true;
    state.store = store;
    state.observer = new MutationObserver(onMutations);
    if (DS.settings.get().enabled) resume();
    DS.settings.onChange(() => {
      if (state.strip) syncControls();
      apply();
    });
    apply();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => DS.safely(apply), { once: true });
    }
  }

  DS.search = {
    isSearchPage,
    start,
    apply,
    slot,
    cardsOf,
    isPromoWidget,
    isSponsored,
    reorder,
    PAGER_SEL,
    controls: () => state.controls,
    setStatus,
    state,
  };
})(globalThis);
