// "Add next 3 pages": runs only when the user clicks. Loads the next result pages one at a
// time, 1 to 3 seconds apart, from the store the user is on, and merges their results into
// this page. Stops at any captcha or sign-in page. Adds at most 3 pages per search in all.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el } = DS;

  // The most pages one search can add, over all clicks: the current page plus 3.
  // A page counts once it has loaded, even if all its results were already shown. A page that
  // was cancelled, blocked or failed does not count, because the next click asks for it again.
  const MAX_PAGES = 3;
  // Present on every search results page, even one with no results left.
  const RESULTS_SEL = '.s-main-slot, [data-component-type="s-search-results"]';

  // Parts of the address that Amazon adds to follow visits. They do not change the results.
  const TRACKING = /^(?:qid|ref_?|crid|sprefix|dib|dib_tag|p[df]_rd_.*)$/;

  const state = {
    controller: null, // set while a scan runs
    search: null, // the search that the values below belong to, as here() gives it
    next: null, // { url, page } or null when there are no more pages
    added: [],
    loaded: 0, // pages loaded for this search, toward MAX_PAGES
    ui: null, // { box, line, cancel } while a run shows its progress
  };

  function capped() {
    return state.loaded >= MAX_PAGES;
  }

  function pageOf(url, fallback) {
    const n = Number(new URL(url, location.href).searchParams.get('page'));
    return Number.isInteger(n) && n > 0 ? n : fallback;
  }

  function withPage(url, page) {
    const u = new URL(url, location.href);
    u.searchParams.set('page', String(page));
    return u.href;
  }

  /** The next page after the given document, from its "Next" link or, without one, by number. */
  function nextAfter(doc, baseUrl, currentPage, hadResults) {
    const a = doc.querySelector('a.s-pagination-next:not(.s-pagination-disabled)[href]');
    if (a) {
      const url = new URL(a.getAttribute('href'), location.href).href;
      return { url, page: pageOf(url, currentPage + 1) };
    }
    const disabled = doc.querySelector('.s-pagination-next.s-pagination-disabled');
    if (disabled || !hadResults) return null;
    // Pages that load more results as you scroll may have no "Next" link.
    return { url: withPage(baseUrl, currentPage + 1), page: currentPage + 1 };
  }

  /** The address that says which search this is, without tracking parts, in a fixed order. */
  function here() {
    const u = new URL(location.href);
    u.searchParams.sort();
    // As text, because a Firefox add-on cannot loop over searchParams.
    const parts = String(u.searchParams)
      .split('&')
      .filter((part) => !TRACKING.test(part.split('=')[0]));
    return u.pathname.replace(/\/(?:ref=[^/]*)?$/, '') + '?' + parts.join('&');
  }

  /**
   * Starts afresh once the page shows another search, or a list that was drawn again without the
   * added results. A scan that is running stops. Returns whether that was so.
   */
  function check() {
    if (state.search === null) return false;
    // While the list is out of the page for a moment, nothing can be said about it.
    const lost =
      state.added.length > 0 && !!DS.search.slot() && !document.querySelector('[data-ds-page]');
    if (state.search === here() && !lost) return false;
    if (state.controller) state.controller.abort();
    const onCancel = !!state.ui && document.activeElement === state.ui.cancel;
    Object.assign(state, {
      controller: null,
      search: null,
      next: null,
      added: [],
      loaded: 0,
      ui: null,
    });
    const c = DS.search.controls();
    c.scanArea.textContent = '';
    c.scan.disabled = false;
    c.scan.removeAttribute('aria-busy');
    if (onCancel) c.scan.focus({ preventScroll: true });
    return true;
  }

  /**
   * The products on this page so far: true once a normal result is there, false while there is
   * only a sponsored copy. That one may be hidden, so it must not keep the normal result out.
   */
  function seenAsins() {
    const seen = new Map();
    for (const c of document.querySelectorAll(DS.card.CARD_SEL)) {
      const asin = c.getAttribute('data-asin');
      if (asin) seen.set(asin, seen.get(asin) || !DS.search.isSponsored(c));
    }
    return seen;
  }

  function pagerRow(slot) {
    return [...slot.children].find((c) => c.querySelector(DS.search.PAGER_SEL)) || null;
  }

  function prepareCard(card, page) {
    DS.makeInert(card);
    for (const img of card.querySelectorAll('img[data-src]')) {
      if (!img.getAttribute('src')) img.setAttribute('src', img.getAttribute('data-src'));
    }
    card.removeAttribute('data-ds-order');
    card.dataset.dsPage = String(page);
    addTag(card);
  }

  /** Shows which page an added card came from. */
  function addTag(card) {
    const page = card.dataset.dsPage;
    if (!page || card.querySelector('.ds-page-tag')) return;
    card.prepend(
      el(
        'span',
        { className: 'ds-ui ds-page-tag', 'aria-label': `From page ${page}` },
        `p.${page}`,
      ),
    );
  }

  function area() {
    return DS.search.controls().scanArea;
  }

  function show(...nodes) {
    const a = area();
    if (!a) return;
    a.textContent = '';
    a.append(...nodes);
  }

  // The progress line and Cancel button are built once per run and only their text changes,
  // so keyboard focus stays on Cancel and screen readers hear each update.
  function progress(page) {
    const text = `Loading page ${page} (${state.loaded + 1} of ${MAX_PAGES})…`;
    const ui = state.ui;
    if (ui && ui.box.isConnected) {
      ui.line.textContent = text;
      return ui.cancel;
    }
    const line = el('p', { role: 'status' }, text);
    const cancel = el(
      'button',
      { type: 'button', className: 'ds-button', on: { click: () => cancelScan() } },
      'Cancel',
    );
    const box = el('div', { className: 'ds-progress' }, line, cancel);
    state.ui = { box, line, cancel };
    show(box);
    return cancel;
  }

  function addedText() {
    const pages = state.added;
    if (!pages.length) return 'No pages added.';
    const count = pages.reduce((sum, p) => sum + p.count, 0);
    const range =
      pages.length === 1
        ? `page ${pages[0].page}`
        : `pages ${pages[0].page} to ${pages[pages.length - 1].page}`;
    return `Added ${range}: ${count} more results, tagged with their page number.`;
  }

  function finish(reason) {
    state.controller = null;
    const c = DS.search.controls();
    let lead = '';
    if (reason === 'captcha') lead = 'Amazon asked for a captcha check, so the scan stopped. ';
    else if (reason === 'signin') lead = 'Amazon asked you to sign in, so the scan stopped. ';
    else if (reason === 'cancelled') lead = 'Stopped. ';
    else if (reason === 'error') lead = 'A page could not be loaded, so the scan stopped. ';
    else if (reason === 'unreadable') {
      lead = 'Amazon sent an error page instead of results, so the scan stopped. ';
    }
    const parts = [lead + addedText()];
    const nodes = [];
    if (state.next) {
      parts.push(capped() ? ` The scan adds up to ${MAX_PAGES} pages per search. ` : ' ');
      nodes.push(
        el(
          'a',
          { href: state.next.url, className: 'ds-continue' },
          `Continue on page ${state.next.page}`,
        ),
      );
    } else if (reason === 'done' || reason === 'end') {
      parts.push(' That was the last page.');
    }
    const ui = state.ui;
    state.ui = null;
    const onCancel = !!ui && document.activeElement === ui.cancel;
    if (ui && ui.box.isConnected) {
      // The same status line now says how the scan ended.
      ui.cancel.remove();
      ui.line.className = 'ds-scan-note';
      ui.line.textContent = parts.join('');
      ui.line.append(...nodes);
    } else {
      show(el('p', { role: 'status', className: 'ds-scan-note' }, parts.join(''), ...nodes));
    }
    if (c.scan) {
      c.scan.disabled = !state.next || capped();
      c.scan.removeAttribute('aria-busy');
      if (onCancel) {
        // A disabled button cannot take focus, so the continue link takes it instead.
        const target = c.scan.disabled ? nodes[0] : c.scan;
        if (target) target.focus({ preventScroll: true });
      }
    }
    DS.search.apply();
  }

  function cancelScan() {
    if (state.controller) state.controller.abort();
  }

  async function start() {
    check();
    if (state.controller || !DS.search.slot()) return;
    if (state.search === null) {
      state.search = here();
      const page = pageOf(location.href, 1);
      state.next = nextAfter(document, location.href, page, true);
    }
    if (!state.next || capped()) {
      finish('end');
      return;
    }
    const run = new AbortController();
    state.controller = run;
    const signal = run.signal;
    const c = DS.search.controls();
    c.scan.disabled = true;
    c.scan.setAttribute('aria-busy', 'true');
    state.ui = null;

    let requests = 0;
    let reason = 'done';
    try {
      while (!capped() && state.next) {
        if (requests > 0) await DS.sleep(1000 + Math.random() * 2000, signal);
        if (check()) return;
        const { url, page } = state.next;
        const cancel = progress(page);
        if (requests === 0) cancel.focus();
        requests += 1;
        const res = await DS.env.fetchSameOrigin(url, { signal }).catch(() => null);
        signal.throwIfAborted();
        if (!res) {
          reason = 'error';
          break;
        }
        // Amazon can show another search in place by now; these results do not belong to it.
        if (check()) return;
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
        const found = [...doc.querySelectorAll(DS.card.CARD_SEL)];
        if (!found.length && !doc.querySelector(RESULTS_SEL)) {
          // An error page such as "We're sorry. An error occurred", not the end of the results.
          reason = 'unreadable';
          break;
        }
        const seen = seenAsins();
        const target = DS.search.slot();
        const before = target ? pagerRow(target) : null;
        let count = 0;
        for (const card of found) {
          const asin = card.getAttribute('data-asin');
          if (!asin || seen.get(asin)) continue;
          const sponsored = DS.card.isSponsored(card);
          if (sponsored && seen.has(asin)) continue;
          seen.set(asin, !sponsored);
          const node = document.importNode(card, true);
          prepareCard(node, page);
          target.insertBefore(node, before);
          count += 1;
        }
        state.next = nextAfter(doc, url, page, found.length > 0);
        state.loaded += 1;
        if (count) state.added.push({ page, count });
        DS.search.apply();
        if (!found.length) {
          reason = 'end';
          state.next = null;
          break;
        }
      }
      if (!state.next && reason === 'done') reason = 'end';
    } catch (err) {
      reason = err && err.name === 'AbortError' ? 'cancelled' : 'error';
      if (reason === 'error') DS.report(err);
    }
    // After check() has started afresh, this run has nothing left to say.
    if (state.controller === run) finish(reason);
  }

  DS.scan = { start, cancel: cancelScan, check, here, nextAfter, prepareCard, addTag, state };
})(globalThis);
