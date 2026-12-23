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
  // How often to look for a list that Amazon has taken out of the page: for up to 5 seconds.
  const LIST_CHECKS = 20;
  const LIST_CHECK_MS = 250;

  // Parts of the address that Amazon adds to follow visits. They do not change the results.
  const TRACKING = /^(?:qid|ref_?|crid|sprefix|dib|dib_tag|p[df]_rd_.*)$/;

  const state = {
    controller: null, // set while a scan runs
    search: null, // the search that the values below belong to, as here() gives it
    next: undefined, // { url, page }, null when there are no more pages, undefined if not known
    added: [],
    loaded: 0, // pages loaded for this search, toward MAX_PAGES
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
    const c = DS.search.controls();
    const onCancel = !!state.controller && c.scanArea.contains(document.activeElement);
    if (state.controller) state.controller.abort();
    Object.assign(state, {
      controller: null,
      search: null,
      next: undefined,
      added: [],
      loaded: 0,
    });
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

  /** Puts the results of a loaded page into the list. Returns how many are new. */
  function addCards(slot, found, page) {
    const seen = seenAsins();
    const before = pagerRow(slot);
    let count = 0;
    for (const card of found) {
      const asin = card.getAttribute('data-asin');
      if (!asin || seen.get(asin)) continue;
      const sponsored = DS.card.isSponsored(card);
      if (sponsored && seen.has(asin)) continue;
      seen.set(asin, !sponsored);
      const node = document.importNode(card, true);
      prepareCard(node, page);
      slot.insertBefore(node, before);
      count += 1;
    }
    return count;
  }

  /** Adds a loaded page. Returns a reason to stop, or null. */
  async function addPage(doc, signal) {
    // Amazon can have the list out of the page for a moment.
    for (let i = 0; !DS.search.slot() && i < LIST_CHECKS; i++) {
      await DS.sleep(LIST_CHECK_MS, signal);
    }
    const slot = DS.search.slot();
    if (!slot) return 'gone';
    // The list that came back can be one without the results added before, or of another search.
    if (check()) return 'moved';
    const { url, page } = state.next;
    const found = [...doc.querySelectorAll(DS.card.CARD_SEL)];
    // First, as it throws when the link cannot be read: then this page must not count either.
    const next = nextAfter(doc, url, page, found.length > 0);
    const count = addCards(slot, found, page);
    state.next = next;
    state.loaded += 1;
    if (count) state.added.push({ page, count });
    DS.search.apply();
    if (!found.length) state.next = null;
    return state.next ? null : 'done';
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

  const LEADS = {
    captcha: 'Amazon asked for a captcha check, so the scan stopped. ',
    signin: 'Amazon asked you to sign in, so the scan stopped. ',
    cancelled: 'Stopped. ',
    error: 'A page could not be loaded, so the scan stopped. ',
    unreadable: 'Amazon sent an error page instead of results, so the scan stopped. ',
    gone: 'The results were no longer on the page, so the scan stopped. ',
  };

  function finish(reason, line) {
    state.controller = null;
    const { scan } = DS.search.controls();
    let text = (LEADS[reason] || '') + addedText();
    let link = null;
    if (state.next) {
      text += capped() ? ` The scan adds up to ${MAX_PAGES} pages per search. ` : ' ';
      link = el(
        'a',
        { href: state.next.url, className: 'ds-continue' },
        `Continue on page ${state.next.page}`,
      );
    } else if (reason === 'done') {
      text += ' That was the last page.';
    }
    scan.disabled = state.next === null || capped();
    scan.removeAttribute('aria-busy');
    line.end(text, scan, link);
    DS.search.apply();
  }

  function cancelScan() {
    if (state.controller) state.controller.abort();
  }

  async function start() {
    check();
    if (state.controller || !DS.search.slot()) return;
    const run = new AbortController();
    const c = DS.search.controls();
    const line = DS.loader.progress(c.scanArea, () => run.abort());
    if (state.search === null) state.search = here();
    if (state.next === undefined) {
      // Stays undefined, so that the next click tries again, when the link cannot be read.
      const page = pageOf(location.href, 1);
      state.next = DS.safely(() => nextAfter(document, location.href, page, true));
    }
    if (!state.next || capped()) {
      finish(state.next === undefined ? 'error' : 'done', line);
      return;
    }
    state.controller = run;
    c.scan.disabled = true;
    c.scan.setAttribute('aria-busy', 'true');
    const sayPage = () =>
      line.say(`Loading page ${state.next.page} (${state.loaded + 1} of ${MAX_PAGES})…`);
    sayPage();
    const reason = await DS.loader.pages({
      max: MAX_PAGES - state.loaded,
      signal: run.signal,
      still: () => !check(),
      next: () => {
        sayPage();
        return state.next.url;
      },
      needs: `${DS.card.CARD_SEL}, ${RESULTS_SEL}`,
      add: (doc) => addPage(doc, run.signal),
    });
    // After check() has started afresh, this run has nothing left to say.
    if (state.controller === run) finish(reason, line);
  }

  DS.scan = { start, cancel: cancelScan, check, here, nextAfter, prepareCard, addTag, state };
})(globalThis);
