// The badge row on result cards and the explanation shown in the pop-up and product page card.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el, MINUS } = DS;

  /** An amount of the item d, in the currency the page shows for it. */
  function money(amount, d, store) {
    return DS.money.write(amount, store, d.currency);
  }

  function refWord(d) {
    return d.ref ? DS.price.REF_WORDS[d.ref.kind] : '';
  }

  /** Spoken form of a badge, so screen readers never read the minus sign as a hyphen. */
  function spokenMain(d) {
    if (!d.ref) return 'No reference price';
    return `${d.pct}% off compared with the ${refWord(d)} price`;
  }

  function couponText(d, store) {
    const c = d.coupon;
    if (!c || d.couponPrice == null) return null;
    if (c.kind === 'pct') return `Coupon ${MINUS}${DS.price.round1(c.value)}%`;
    if (c.kind === 'amount') return `Coupon ${MINUS}${money(c.value, d, store)}`;
    return `${money(d.couponPrice, d, store)} with coupon`;
  }

  /** The one trust signal a card has room for, in the agreed order. */
  function trustSignal(d) {
    if (d.primeOnly) return { type: 'prime', text: 'Prime-only price' };
    if (d.checkHistory) return { type: 'history', text: 'Check price history' };
    if (d.low30) return { type: 'low30', text: 'Lowest in 30 days' };
    if (d.deal) return { type: 'deal', text: d.deal };
    return null;
  }

  /**
   * What goes on a card: the % badge, the coupon chip and one trust signal, at most three.
   * Returns [] for items that show no price.
   */
  function badgeItems(d, s, store) {
    if (!d.readable) return [];
    const items = [];
    if (d.ref) {
      const text = s.compact ? `${MINUS}${d.pct}%` : `${MINUS}${d.pct}% vs ${refWord(d)}`;
      items.push({ type: 'pct', text, level: DS.price.level(d.pct), spoken: spokenMain(d) });
    } else {
      items.push({
        type: 'none',
        text: s.compact ? 'No ref.' : 'No reference price',
        spoken: spokenMain(d),
      });
    }
    const coupon = couponText(d, store);
    if (coupon) items.push({ type: 'coupon', text: coupon });
    const signal = trustSignal(d);
    if (signal) items.push(signal);
    return items.slice(0, 3);
  }

  /** The facts that decide what the badge and its pop-up show, to tell when they must change. */
  function factsKey(d) {
    return JSON.stringify([
      d.price,
      d.currency,
      d.ref && [d.ref.kind, d.ref.amount],
      d.coupon && [d.coupon.kind, d.coupon.value],
      d.primeOnly,
      d.low30,
      d.deal,
      d.inCart,
      d.sponsored,
      d.url,
    ]);
  }

  /** Spoken name that starts with the visible words, so voice control can find the badge. */
  function labelFor(item) {
    const spoken = item.spoken && item.spoken !== item.text ? `, ${item.spoken}` : '';
    return `${item.text}${spoken}. Show details`;
  }

  /** Builds the badge row element. onOpen(button) is called when the main badge is used. */
  function buildRow(d, s, store, onOpen) {
    return rowFromItems(badgeItems(d, s, store), onOpen);
  }

  /** The first item becomes the button that opens the pop-up; the rest are plain chips. */
  function rowFromItems(items, onOpen) {
    if (!items.length) return null;
    const row = el('div', { className: 'ds-ui ds-badges' });
    items.forEach((item, i) => {
      const shade =
        item.type === 'none' ? 'ds-none' : item.level != null ? 'ds-l' + item.level : '';
      if (i === 0) {
        row.append(
          el(
            'button',
            {
              type: 'button',
              className: `ds-badge ${shade}`,
              'aria-haspopup': 'dialog',
              'aria-expanded': 'false',
              'aria-label': labelFor(item),
              on: { click: (e) => onOpen(e.currentTarget) },
            },
            item.text,
          ),
        );
      } else {
        const label = item.spoken ? { 'aria-label': item.spoken } : {};
        row.append(
          el('span', { className: `ds-chip ${shade || 'ds-' + item.type}`, ...label }, item.text),
        );
      }
    });
    return row;
  }

  /**
   * The element inside the card to put the row before: the price's row, else its parent, else
   * the price itself. Never the card, so the row never lands outside it.
   */
  function priceAnchor(card, price) {
    const row = price.closest('.a-row');
    if (row && row !== card && card.contains(row)) return row;
    const parent = price.parentElement;
    if (parent && parent !== card && card.contains(parent)) return parent;
    return price;
  }

  /** Puts the row just above the price, never over the photo or Amazon's ribbons. */
  function placeRow(card, row) {
    const old = card.querySelector(':scope .ds-badges');
    if (old) old.remove();
    if (!row) return;
    const recipe = card.querySelector('[data-cy="price-recipe"]');
    if (recipe && recipe.parentElement) {
      recipe.parentElement.insertBefore(row, recipe);
      return;
    }
    const price = card.querySelector('.a-price');
    const anchor = price && priceAnchor(card, price);
    if (anchor) {
      anchor.parentElement.insertBefore(row, anchor);
      return;
    }
    const title = card.querySelector('h2');
    const after = (title && (title.closest('[data-cy="title-recipe"]') || title)) || null;
    if (after) after.after(row);
    else card.prepend(row);
  }

  function para(text, className) {
    return el('p', { className: className || null }, text);
  }

  /**
   * The explanation, in Amazon's own terms. Shared by the badge pop-up and the product page card.
   * opts.yearLow: a promise from DS.history.loadYearLow, or a ready result.
   * opts.historyUrl: link to the product page that holds Amazon's price history.
   */
  function explanation(d, store, opts = {}) {
    const parts = [];
    const m = (n) => money(n, d, store);
    if (d.ref) {
      const word = refWord(d);
      parts.push(para(DS.price.REF_MEANINGS[d.ref.kind], 'ds-meaning'));
      parts.push(
        el(
          'dl',
          { className: 'ds-math' },
          el('dt', null, `${word} price`),
          el('dd', null, m(d.ref.amount)),
          el('dt', null, 'Price now'),
          el('dd', null, m(d.price)),
          el('dt', null, 'You save'),
          el('dd', null, `${m(DS.money.round(d.ref.amount - d.price, d.currency))} (${d.pct}%)`),
        ),
      );
    } else {
      parts.push(
        para(
          'Amazon shows no List, Typical or Was price for this item, so there is nothing to measure a discount against.',
          'ds-meaning',
        ),
      );
    }
    if (d.couponPrice != null) {
      const c = d.coupon;
      const cut = DS.money.round(d.price - d.couponPrice, d.currency);
      let how;
      if (c.kind === 'pct') how = `${DS.price.round1(c.value)}% off`;
      else if (c.kind === 'amount') how = `${m(c.value)} off`;
      else how = `you pay ${m(d.couponPrice)}`;
      const base = d.ref
        ? `, ${d.total}% below the ${refWord(d)} price`
        : `, ${d.couponPct}% below the current price`;
      parts.push(
        para(
          `Coupon (${how}): ${m(d.price)} ${MINUS} ${m(cut)} = ${m(d.couponPrice)}${base}. ` +
            'Clip or apply the coupon on Amazon to get this price.',
          'ds-coupon-math',
        ),
      );
    }
    if (d.primeOnly) {
      parts.push(para('This price is for Prime members only. Without Prime you may pay more.'));
    }
    if (d.checkHistory) {
      parts.push(
        para(
          `${d.pct}% off a ${refWord(d)} price: suggested prices can sit above what the item usually sells for. Check the price history before you rely on this discount.`,
          'ds-caution',
        ),
      );
    }
    if (d.low30) parts.push(para('Amazon marks this as the lowest price in the last 30 days.'));
    if (d.deal) parts.push(para(`Deal: ${d.deal}.`));
    if (opts.yearLow) parts.push(yearLowLine(d, store, opts.yearLow));
    if (opts.historyUrl) {
      parts.push(
        el(
          'p',
          null,
          el(
            'a',
            { href: opts.historyUrl, className: 'ds-history-link' },
            "Amazon's price history (on the product page)",
          ),
        ),
      );
    }
    return parts;
  }

  function yearLowMessage(d, store, result) {
    const m = (n) => money(n, d, store);
    if (!result || result.status === 'loading') return '1-year low: loading…';
    if (result.status === 'found') {
      const low = result.amount;
      // Amazon's 1-year low is a price before coupons, so it is compared with the same.
      const now = d.price;
      if (now == null) return `1-year low: ${m(low)}.`;
      if (now <= low) return `1-year low: ${m(low)}. This is at or below the 1-year low.`;
      const above = DS.price.shownPercent((now / low - 1) * 100);
      return `1-year low: ${m(low)}. The price now is ${above}% above it.`;
    }
    if (result.status === 'none') return 'Amazon shows no 1-year low for this item.';
    if (result.status === 'blocked') {
      return 'Could not load the 1-year low: Amazon asked for a check. Open the product page instead.';
    }
    return 'Could not load the 1-year low.';
  }

  /** A line that fills in once the 1-year low arrives. */
  function yearLowLine(d, store, source) {
    const line = el('p', { className: 'ds-yearlow', 'aria-live': 'polite' });
    if (source && typeof source.then === 'function') {
      line.textContent = yearLowMessage(d, store, { status: 'loading' });
      source.then((result) => {
        line.textContent = yearLowMessage(d, store, result);
      });
    } else {
      line.textContent = yearLowMessage(d, store, source);
    }
    return line;
  }

  function title(d) {
    if (!d.ref) return 'No reference price';
    return `${MINUS}${d.pct}% vs ${refWord(d)} price`;
  }

  DS.badge = {
    badgeItems,
    factsKey,
    buildRow,
    rowFromItems,
    money,
    para,
    placeRow,
    explanation,
    yearLowMessage,
    yearLowLine,
    title,
    spokenMain,
    couponText,
    trustSignal,
  };
})(globalThis);
