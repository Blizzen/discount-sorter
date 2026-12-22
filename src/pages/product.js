// Product pages: an "Explain this price" card under the price, collapsed until opened.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el, MINUS, DOT } = DS;

  const state = { store: null, card: null, key: null, expanded: false, observer: null };

  function isProductPage(loc) {
    return /\/(?:dp|gp\/product|gp\/aw\/d)\/[A-Z0-9]{10}(?:[/?]|$)/.test(loc.pathname);
  }

  /** Amazon's own price history control on this page, if it has one. */
  function historyControl() {
    for (const n of document.querySelectorAll('a, button, [role="button"]')) {
      if (n.closest('.ds-ui')) continue;
      if (/price history/i.test(DS.normalize(n.textContent))) return n;
    }
    return null;
  }

  function summary(d) {
    if (!d.ref)
      return d.couponPrice != null ? `coupon ${MINUS}${d.couponPct}%` : 'no reference price';
    return `${MINUS}${d.pct}% vs ${DS.price.REF_WORDS[d.ref.kind]}`;
  }

  /**
   * Written each time the card is opened: Amazon can add its price history long after the price,
   * and looking for it means reading the whole page.
   */
  function fillBody(body, d) {
    const yearLow = DS.history.parseYearLow(document);
    body.replaceChildren(
      ...DS.badge.explanation(d, state.store, {
        yearLow: yearLow ? { status: 'found', amount: yearLow } : { status: 'none' },
      }),
    );
    const control = historyControl();
    if (control) {
      body.append(
        el(
          'p',
          null,
          el(
            'button',
            {
              type: 'button',
              className: 'ds-link',
              on: {
                click: () => {
                  control.scrollIntoView({ block: 'center' });
                  control.click();
                  if (typeof control.focus === 'function') control.focus();
                },
              },
            },
            "Show Amazon's price history",
          ),
        ),
      );
    }
  }

  function buildCard(d) {
    const bodyId = DS.uid('card-body');
    const body = el('div', { id: bodyId, className: 'ds-card-body' });
    if (state.expanded) fillBody(body, d);
    body.hidden = !state.expanded;
    const toggle = el(
      'button',
      {
        type: 'button',
        className: 'ds-card-toggle',
        'aria-expanded': String(state.expanded),
        'aria-controls': bodyId,
        on: {
          click: () => {
            state.expanded = !state.expanded;
            if (state.expanded) fillBody(body, d);
            toggle.setAttribute('aria-expanded', String(state.expanded));
            body.hidden = !state.expanded;
          },
        },
      },
      'Explain this price',
      el('span', { className: 'ds-card-summary' }, ` ${DOT} ${summary(d)}`),
    );
    return el(
      'section',
      { className: 'ds-ui ds-card', 'aria-label': 'Discount Sorter' },
      el('h2', { className: 'ds-card-heading' }, toggle),
      body,
    );
  }

  function render() {
    const settings = DS.settings.get();
    const block = DS.card.productPriceBlock(document);
    const d =
      settings.enabled && block
        ? DS.safely(() => DS.card.readProduct(document, state.store), null)
        : null;
    if (!d) {
      if (state.card) state.card.remove();
      state.card = null;
      state.key = null;
      return;
    }
    const key = JSON.stringify([
      d.price,
      d.ref && [d.ref.kind, d.ref.amount],
      d.couponPrice,
      d.coupon,
      d.primeOnly,
      d.low30,
      d.deal,
    ]);
    if (state.card && state.card.isConnected && key === state.key) return;
    const hadFocus = state.card && state.card.contains(document.activeElement);
    if (state.card) state.card.remove();
    state.key = key;
    state.card = buildCard(d);
    block.after(state.card);
    if (hadFocus) state.card.querySelector('.ds-card-toggle').focus();
  }

  function renderNow() {
    pause();
    try {
      DS.safely(render);
    } finally {
      resume();
    }
  }

  // Product pages keep changing while they load, so the wait is capped at one second.
  const schedule = DS.debounce(renderNow, 200, 1000);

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
    // Amazon redraws the price when another size or color is picked.
    state.observer = new MutationObserver((records) => {
      if (records.some((r) => !(r.target.closest && r.target.closest('.ds-ui')))) schedule();
    });
    DS.settings.onChange(schedule);
    const go = () => {
      renderNow();
      schedule();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', go, { once: true });
    } else {
      go();
    }
  }

  DS.product = { isProductPage, start, render };
})(globalThis);
