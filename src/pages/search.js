// Search results: badges on each card, the control strip, ordering and filters.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el, MINUS, DOT } = DS;

  const PROMO_TEXT =
    /^(Sponsored|Editorial recommendations|Top rated from our brands|Amazon brands|Brands related to your search|Featured from our brands|Related brands|Shop by brand)\b/i;
  const PAGER_SEL = '.s-pagination-strip, .s-pagination-container, a.s-pagination-next';

  const state = {
    store: null,
    controls: {},
    numbers: {}, // the numbers the boxes stand for
    typing: null, // the box with a number that is not saved yet
  };

  function isSearchPage(loc) {
    return /^\/s(?:\/|$)/.test(loc.pathname);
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
        yearLow: url ? DS.history.loadYearLow(url, store, d.currency) : null,
        historyUrl: url,
      }),
    }));
  }

  function isSponsored(card) {
    const d = list.factsOf(card);
    return d ? d.sponsored : DS.card.isSponsored(card);
  }

  function placeRow(card, row) {
    if (card.dataset.dsPage && DS.scan) DS.scan.addTag(card);
    DS.badge.placeRow(card, row);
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

  function filter(items, settings, slot) {
    showCurrency(items);
    for (const item of items) {
      const v = DS.order.verdict(item.data, settings);
      const hide = v === 'sponsored' || (v === 'filtered' && !settings.dim);
      item.el.classList.toggle('ds-hidden', hide);
      item.el.classList.toggle('ds-dimmed', v === 'filtered' && settings.dim);
      markOutside(item.el, v === 'filtered' && settings.dim);
    }
    for (const child of slot.children) {
      if (child.matches(DS.card.CARD_SEL)) continue;
      child.classList.toggle('ds-hidden', settings.hideSponsored && isPromoWidget(child));
    }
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
      (c.savedOption = el('option', { value: 'saved' })),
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

    c.savedSign = el('span');
    c.moreBody = el(
      'div',
      { id: moreId, className: 'ds-row ds-more', role: 'group', 'aria-label': 'More filters' },
      el('label', { className: 'ds-field' }, 'Saved at least ', c.savedSign, minSaved),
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

  /** The labels name the currency of the first result with a price: Amazon shows only one. */
  function showCurrency(items) {
    const c = state.controls;
    const first = items.find((i) => i.data.readable);
    const mark = DS.money.markOf(state.store, first && first.data.currency);
    const text = `${mark || 'Amount'} saved`;
    if (c.savedOption.textContent === text) return;
    c.savedOption.textContent = text;
    c.savedSign.textContent = mark;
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

  function placeStrip(strip, slot) {
    const bar = document.querySelector('[data-component-type="s-result-info-bar"]');
    if (bar && bar.parentElement) bar.after(strip);
    else slot.before(strip);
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

  const list = DS.list.create({
    listSel: '.s-main-slot',
    itemSel: DS.card.CARD_SEL,
    setting: 'order',
    ownOrder: 'amazon',
    read: (card) => DS.card.readSearchCard(card, state.store),
    key: DS.badge.factsKey,
    buildRow: (d, s) => DS.badge.buildRow(d, s, state.store, (b) => openDetails(b, d)),
    placeRow,
    buildStrip,
    placeStrip,
    sync: syncControls,
    filter,
    status: statusText,
    stop: () => DS.scan && DS.scan.cancel(),
    scope: () => DS.scan.here(),
  });

  function apply() {
    list.apply();
  }

  function start(store) {
    state.store = store;
    list.start();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => DS.safely(apply), { once: true });
    }
  }

  DS.search = {
    isSearchPage,
    start,
    apply,
    slot: list.find,
    isSponsored,
    PAGER_SEL,
    controls: () => state.controls,
  };
})(globalThis);
