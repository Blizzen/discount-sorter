// Shared helpers. Every file adds its part to the DS namespace, which lives in the content
// script's own scope and is never visible to the page.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  DS.MINUS = '−';
  DS.DOT = '·';
  DS.ISSUES_URL = 'https://github.com/Blizzen/discount-sorter/issues';

  /**
   * Builds an element without parsing HTML.
   * props: className, text, on: { event: handler }, dataset: {}, anything else is an attribute.
   */
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value == null || value === false) continue;
        if (key === 'className') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'on') {
          for (const [type, fn] of Object.entries(value)) node.addEventListener(type, fn);
        } else if (key === 'dataset') Object.assign(node.dataset, value);
        else node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      node.append(child);
    }
    return node;
  }

  const HIDDEN_SEL =
    '.aok-hidden, .a-hidden, .aok-offscreen-hidden, .a-popover-preload, [hidden], template, script, ' +
    'style, noscript, ' +
    '.a-price > [aria-hidden="true"], .ds-ui';
  const BLOCK_TAGS = new Set([
    'DIV',
    'P',
    'LI',
    'UL',
    'OL',
    'BR',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'TR',
    'TD',
    'TABLE',
    'SECTION',
  ]);

  function isHidden(node) {
    if (node.matches(HIDDEN_SEL)) return true;
    const style = node.getAttribute('style');
    return !!style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(style);
  }

  /**
   * Text a shopper can see (or a screen reader reads), skipping the hidden duplicate copies
   * Amazon keeps in the page and the visual half of split prices. Whitespace is collapsed.
   */
  function visibleText(node) {
    if (!node) return '';
    let out = '';
    const walk = (n) => {
      if (n.nodeType === 3) {
        out += n.nodeValue;
        return;
      }
      if (n.nodeType !== 1 || isHidden(n)) return;
      const block = BLOCK_TAGS.has(n.tagName);
      if (block) out += ' ';
      // Not childNodes: looping over that takes much longer in Chrome.
      for (let child = n.firstChild; child; child = child.nextSibling) walk(child);
      if (block) out += ' ';
    };
    walk(node);
    return normalize(out);
  }

  function normalize(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const reported = new Set();

  /**
   * Writes an error that should not happen to the browser console, where a user can find it for a
   * report. Each message once per page, and never anything from the page itself.
   */
  function report(err) {
    // Firefox repeats the address in this message.
    if (/ is not a valid URL/.test(err)) err = new TypeError('An address on the page is not valid');
    if (reported.has(String(err))) return;
    reported.add(String(err));
    console.warn('Discount Sorter:', err);
  }

  /** Runs fn and returns its result, or fallback if it throws. One bad card stops nothing else. */
  function safely(fn, fallback) {
    try {
      return fn();
    } catch (err) {
      report(err);
      return fallback;
    }
  }

  /**
   * Runs fn once calls stop for ms. With maxWait, it also runs at least that often while calls
   * keep coming, so a page that never stops changing still gets updated.
   */
  function debounce(fn, ms, maxWait) {
    let timer = null;
    let since = 0;
    return function (...args) {
      const now = Date.now();
      if (timer === null) since = now;
      clearTimeout(timer);
      const wait = maxWait ? Math.max(0, Math.min(ms, since + maxWait - now)) : ms;
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, wait);
    };
  }

  function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Cancelled', 'AbortError'));
          },
          { once: true },
        );
      }
    });
  }

  /** The positions in a list of different numbers that form its longest rising run, as a Set. */
  function risingRun(list) {
    const tails = []; // tails[n]: where the best run of n + 1 numbers ends
    const before = [];
    list.forEach((value, i) => {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[tails[mid]] < value) lo = mid + 1;
        else hi = mid;
      }
      before[i] = lo ? tails[lo - 1] : -1;
      tails[lo] = i;
    });
    const run = new Set();
    for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = before[i]) run.add(i);
    return run;
  }

  /**
   * Puts the children of parent in the desired order (all of them, each once). Moves as few as
   * possible: a moved card is laid out again, reloads any frame inside it and loses focus.
   */
  function arrange(parent, desired) {
    const at = new Map([...parent.children].map((c, i) => [c, i]));
    const stay = risingRun(desired.map((c) => at.get(c)));
    if (stay.size === desired.length) return;
    const focused = document.activeElement;
    for (let i = desired.length - 1; i >= 0; i--) {
      if (!stay.has(i)) parent.insertBefore(desired[i], desired[i + 1] || null);
    }
    if (focused !== document.activeElement && parent.contains(focused)) {
      focused.focus({ preventScroll: true });
    }
  }

  const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'data']);

  /**
   * Makes nodes copied from a fetched page inert before they join this page: removes scripts,
   * inline event handlers such as onclick, and javascript: addresses.
   */
  function makeInert(node) {
    for (const s of node.querySelectorAll('script, noscript')) s.remove();
    for (const n of [node, ...node.querySelectorAll('*')]) {
      for (const attr of [...n.attributes]) {
        const name = attr.name.toLowerCase();
        const isHandler = name.startsWith('on');
        // Browsers ignore spaces and control characters in an address, so drop them first.
        const bare = [...attr.value].filter((ch) => ch.charCodeAt(0) > 32).join('');
        const isScriptUrl = URL_ATTRS.has(name) && /^javascript:/i.test(bare);
        if (isHandler || isScriptUrl) n.removeAttribute(attr.name);
      }
    }
    return node;
  }

  let idCounter = 0;
  function uid(prefix) {
    idCounter += 1;
    return `ds-${prefix}-${idCounter}`;
  }

  Object.assign(DS, {
    el,
    visibleText,
    normalize,
    isHidden,
    report,
    safely,
    debounce,
    sleep,
    arrange,
    uid,
    makeInert,
  });
})(globalThis);
