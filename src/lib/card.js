// Reads the facts from Amazon's markup: search result cards, the product page price block and
// wishlist items. Every reader returns plain data and never changes the page.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const P = () => DS.price;

  const CARD_SEL = 'div[data-component-type="s-search-result"]';
  const SPONSORED_SEL = [
    '.puis-sponsored-label-text',
    '.s-sponsored-label-text',
    '[aria-label^="Sponsored"]',
    'a[href*="/sspa/click"]',
  ].join(',');

  function hiddenWithin(node, stop) {
    for (let n = node; n && n !== stop; n = n.parentElement) {
      if (n.nodeType === 1 && !n.matches('.a-price > [aria-hidden="true"]') && DS.isHidden(n)) {
        return true;
      }
    }
    return false;
  }

  /** Text right before a price, such as "Typical:" or "List Price:", looking up a few levels. */
  function labelBefore(node, stop) {
    let n = node;
    for (let depth = 0; depth < 4 && n && n !== stop; depth++) {
      let text = '';
      for (let s = n.previousSibling; s; s = s.previousSibling) {
        const t = s.nodeType === 3 ? s.nodeValue : s.nodeType === 1 ? DS.visibleText(s) : '';
        text = t + ' ' + text;
        if (DS.normalize(text).length > 60) break;
      }
      text = DS.normalize(text);
      if (text) return text.slice(-60);
      n = n.parentElement;
    }
    return '';
  }

  /**
   * The amount from the visual half of a split price: symbol, whole part and fraction. The
   * whole part holds the decimal point in its own span, so only its digits are kept.
   */
  function splitAmount(priceEl) {
    const whole = priceEl.querySelector('.a-price-whole');
    if (!whole) return null;
    let digits = '';
    for (const n of whole.childNodes) {
      if (n.nodeType === 1 && n.matches('.a-price-decimal')) continue;
      digits += n.textContent;
    }
    digits = digits.replace(/\D/g, '');
    if (!digits) return null;
    const fractionEl = priceEl.querySelector('.a-price-fraction');
    const fraction = fractionEl ? fractionEl.textContent.replace(/\D/g, '') : '';
    const value = parseFloat(fraction ? `${digits}.${fraction}` : digits);
    return Number.isFinite(value) ? value : null;
  }

  function amountOf(priceEl) {
    const off = priceEl.querySelector('.a-offscreen');
    if (off && DS.normalize(off.textContent)) return P().parseAmount(off.textContent);
    // Product pages can leave the screen reader copy blank and show only the split parts.
    const split = splitAmount(priceEl);
    if (split != null) return split;
    return P().parseAmount(DS.visibleText(priceEl));
  }

  function isStruck(priceEl) {
    if (priceEl.getAttribute('data-a-strike') === 'true') return true;
    if (priceEl.closest('s, del, strike')) return true;
    return /line-through/.test(priceEl.getAttribute('style') || '');
  }

  /** The price you pay now: the first visible non-reference price. */
  function currentPrice(scope) {
    const sel = '.a-price:not(.a-text-price):not([data-a-strike="true"])';
    for (const p of scope.querySelectorAll(sel)) {
      if (p.closest('.ds-ui') || hiddenWithin(p, scope)) continue;
      const amount = amountOf(p);
      if (amount != null && amount > 0) return { el: p, amount };
    }
    return null;
  }

  /** Every reference price on a card, with what its label says it is. */
  function referencePrices(scope, store) {
    const refs = [];
    for (const p of scope.querySelectorAll('.a-price.a-text-price, .a-text-price.a-price')) {
      if (p.closest('.ds-ui') || hiddenWithin(p, scope)) continue;
      const amount = amountOf(p);
      if (amount == null) continue;
      const label = labelBefore(p, scope);
      let kind = P().classifyLabel(label);
      if (kind === 'list' && store && store.listWord === 'RRP' && /\brrp\b/i.test(label)) {
        kind = 'rrp';
      }
      if (!kind || kind === 'unknown') kind = isStruck(p) ? defaultKind(store) : 'ignore';
      refs.push({ kind, amount, label });
    }
    if (!refs.length) {
      // Some layouts print the reference as plain text.
      const text = DS.visibleText(scope);
      const re = new RegExp(
        String.raw`\b(List Price|List|Typical price|Typical|Was|RRP)\s*:\s*(${P().MONEY})`,
        'gi',
      );
      let m;
      while ((m = re.exec(text))) {
        const kind = P().classifyLabel(m[1]);
        refs.push({ kind, amount: P().parseAmount(m[2]), label: m[1] });
      }
    }
    return refs;
  }

  function defaultKind(store) {
    return store && store.listWord === 'RRP' ? 'rrp' : 'list';
  }

  /** Deal chips, the 30-day low and Prime-only prices, from visible text. */
  function flagsFromText(text) {
    let deal = null;
    if (/lightning deal/i.test(text)) deal = 'Lightning deal';
    else if (/limited[- ]time deal/i.test(text)) deal = 'Limited time deal';
    else if (/prime (?:exclusive|member) deal/i.test(text)) deal = 'Prime exclusive deal';
    else if (/deal of the day/i.test(text)) deal = 'Deal of the day';
    // Only wording about the price counts. Signed-out cards also say "Join Prime to get FREE
    // delivery", which is about shipping, not about a members-only price.
    const primeOnly =
      /exclusive prime (?:price|deal|discount|savings?)/i.test(text) ||
      /prime (?:exclusive|member|members['’]?) (?:price|deal|discount|savings?)/i.test(text) ||
      /join prime to buy this item/i.test(text) ||
      /prime[- ]only (?:price|deal|discount|offer)/i.test(text);
    const low30 = /lowest price in (?:the )?(?:last |past )?30 days/i.test(text);
    return { deal, primeOnly, low30 };
  }

  function isSponsored(card) {
    if (card.classList.contains('AdHolder')) return true;
    if (card.querySelector(SPONSORED_SEL)) return true;
    // Most cards are not sponsored; this spares them the look at every element below.
    if (!/sponsored/i.test(card.textContent)) return false;
    for (const el of card.querySelectorAll('span, div, a')) {
      if (el.childElementCount === 0 && /^sponsored$/i.test(DS.normalize(el.textContent))) {
        return true;
      }
    }
    return false;
  }

  function productUrl(card, asin) {
    const a =
      card.querySelector('h2 a[href]') ||
      card.querySelector('a[href*="/dp/"]') ||
      card.querySelector('a.a-link-normal[href]');
    if (a) {
      const href = a.getAttribute('href');
      const dp = href && href.match(/\/dp\/([A-Z0-9]{10})/);
      if (dp) return '/dp/' + dp[1];
    }
    return asin ? '/dp/' + asin : null;
  }

  /** Facts and numbers for one search result card. */
  function readSearchCard(card, store) {
    const recipe = card.querySelector('[data-cy="price-recipe"]') || card;
    const text = DS.visibleText(card);
    const inCart = /see price in cart|click to see price/i.test(text);
    const now = currentPrice(recipe) || (recipe !== card ? currentPrice(card) : null);
    let refs = referencePrices(recipe, store);
    if (recipe !== card && !refs.some((r) => P().REF_WORDS[r.kind])) {
      refs = refs.concat(referencePrices(card, store).filter((r) => P().REF_WORDS[r.kind]));
    }
    const asin = card.getAttribute('data-asin') || null;
    const title = card.querySelector('h2');
    const facts = {
      asin,
      title: title ? DS.normalize(title.textContent) : '',
      url: productUrl(card, asin),
      price: inCart && !now ? null : now ? now.amount : null,
      refs,
      coupon: P().parseCoupon(text),
      inCart,
      sponsored: isSponsored(card),
      ...flagsFromText(text),
    };
    return P().analyze(facts);
  }

  // Product page

  const PRICE_BLOCKS = [
    '#corePriceDisplay_desktop_feature_div',
    '#corePrice_desktop',
    '#corePrice_feature_div',
    '#apex_desktop',
  ];
  const FLAG_BLOCKS = [
    '#apex_desktop',
    '#corePriceDisplay_desktop_feature_div',
    '#corePrice_desktop',
    '#corePrice_feature_div',
    '#promoPriceBlockMessage_feature_div',
    '#couponBadgeRegularVpc',
    '#dealBadge_feature_div',
    '#primeExclusivePricingMessage',
    '#pep_feature_div',
    '#apex_offerDisplay_desktop',
  ];

  /** The element that holds the product price, or null. */
  function productPriceBlock(doc) {
    for (const sel of PRICE_BLOCKS) {
      const node = doc.querySelector(sel);
      if (node && node.querySelector('.a-price')) return node;
    }
    return null;
  }

  function productText(doc) {
    const seen = [];
    for (const sel of FLAG_BLOCKS) {
      const node = doc.querySelector(sel);
      if (!node || seen.some((s) => s.contains(node))) continue;
      seen.push(node);
    }
    return seen.map((n) => DS.visibleText(n)).join(' ');
  }

  /** Facts and numbers for the product page, or null when it shows no price. */
  function readProduct(doc, store) {
    const block = productPriceBlock(doc);
    if (!block) return null;
    const pay = block.querySelector('.priceToPay, .apexPriceToPay, .reinventPricePriceToPayMargin');
    const now = (pay && { amount: amountOf(pay) }) || currentPrice(block);
    if (!now || now.amount == null) return null;
    const text = productText(doc);
    const asinInput = doc.querySelector('input#ASIN, input[name="ASIN"]');
    const pathAsin = (location.pathname.match(/\/(?:dp|product|d)\/([A-Z0-9]{10})/) || [])[1];
    const facts = {
      asin: (asinInput && asinInput.value) || pathAsin || null,
      price: now.amount,
      refs: referencePrices(block, store),
      coupon: P().parseCoupon(text),
      inCart: false,
      sponsored: false,
      ...flagsFromText(text),
    };
    return P().analyze(facts);
  }

  // Wishlist

  const WISHLIST_ITEM_SEL = 'li[data-itemid]';

  /** "Price dropped 41% (was $50.00 when added to List)" */
  function parseDrop(text) {
    const m = DS.normalize(text).match(
      new RegExp(
        String.raw`price dropped\s*(\d{1,2}(?:\.\d+)?)\s*%\s*\(?\s*was\s*(${P().MONEY})\s*when added`,
        'i',
      ),
    );
    if (!m) return null;
    return { pct: Number(m[1]), was: P().parseAmount(m[2]) };
  }

  /** The product of a result card or wishlist item, or null. */
  function asinOf(node) {
    const own = node.getAttribute('data-asin');
    if (own) return own;
    const params = node.getAttribute('data-reposition-action-params') || '';
    const link = node.querySelector('a[href*="/dp/"]');
    const m =
      params.match(/ASIN:([A-Z0-9]{10})/) ||
      (link && link.getAttribute('href').match(/\/dp\/([A-Z0-9]{10})/));
    return m ? m[1] : null;
  }

  function readWishlistItem(li, store) {
    const priceBox = li.querySelector('[id^="itemPrice_"]') || li;
    const now = currentPrice(priceBox) || currentPrice(li);
    let price = now ? now.amount : null;
    if (price == null) {
      const attr = Number(li.getAttribute('data-price'));
      if (Number.isFinite(attr) && attr > 0) price = attr;
    }
    const text = DS.visibleText(li);
    const asin = asinOf(li);
    const link = li.querySelector('a[href*="/dp/"]');
    const facts = {
      asin,
      title: link ? DS.normalize(link.getAttribute('title') || link.textContent) : '',
      url: asin ? '/dp/' + asin : null,
      price,
      refs: referencePrices(li, store),
      coupon: P().parseCoupon(text),
      inCart: false,
      sponsored: false,
      ...flagsFromText(text),
    };
    const d = P().analyze(facts);
    const drop = parseDrop(text);
    if (drop && drop.was && price != null && drop.was > price) {
      d.drop = {
        was: drop.was,
        pct: P().shownPercent(P().exactPercentOff(drop.was, price)),
        saved: P().roundCents(drop.was - price),
      };
    } else if (drop) {
      d.drop = { was: drop.was, pct: Math.round(drop.pct), saved: 0 };
    } else {
      d.drop = null;
    }
    return d;
  }

  DS.card = {
    asinOf,
    readProduct,
    productPriceBlock,
    readWishlistItem,
    parseDrop,
    WISHLIST_ITEM_SEL,
    CARD_SEL,
    SPONSORED_SEL,
    readSearchCard,
    isSponsored,
    currentPrice,
    referencePrices,
    flagsFromText,
    labelBefore,
    productUrl,
    amountOf,
    hiddenWithin,
  };
})(globalThis);
