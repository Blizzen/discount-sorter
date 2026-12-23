// A list on the page, such as search results or a wishlist: numbers its items so the page's own
// order can come back, reads each item once, places the badges, puts the items in order, watches
// the page for changes, and undoes all of it when switched off.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  // A badge that the page removes this often, each time this soon, is not put back again.
  const MAX_REPEATS = 10;
  const QUICK_MS = 800;
  const WAIT_MS = 120;
  const MARKED_SEL = '.ds-hidden, .ds-dimmed, [data-ds-order]';

  /**
   * page says what is special about the list. s is the settings, facts what read() returned, and
   * items are { el, data: facts, index: the place in the page's own order }.
   *   listSel, itemSel        the list element, and the items among its children
   *   setting, ownOrder       the setting that holds the order, and its value for the page's own
   *   read(el), key(facts)    the facts of an item, and text that changes when its badge must
   *   buildRow(facts, s)      the badge row, or null
   *   placeRow(el, row)       puts it into the item in place of an older one
   *   buildStrip(), placeStrip(strip, list), sync(s)   the controls, and their state
   *   filter(items, s, list)  hides what the settings leave out, and updates the strip's labels
   *   status(items, s)        the text of the status line
   *   stop()                  ends any loading, when switched off
   *   scope()                 optional: which list this is, when the page can show another in place
   */
  function create(page) {
    let observer = null;
    let strip = null;
    let data = new WeakMap(); // what was read from each item
    const stale = new Set(); // items that the page changed since they were read
    let removed = false; // whether the page took items out since the last apply()
    let touched = new WeakSet(); // everything in the list that may carry a mark, and a way to
    let refs = []; // reach it, also when the page has taken it out, without keeping it alive
    // As the last apply() left it:
    let list = null;
    let items = [];
    let shown = [];
    let order = null;
    let scope;

    const find = () => document.querySelector(page.listSel);
    const itemsOf = (ul) => [...ul.children].filter((c) => c.matches(page.itemSel));

    // Reading and badges

    const hasRow = (item) => !!item.querySelector('.ds-badges');

    /** The facts of an item, read once, and again only when the page changes the item. */
    function entryFor(item) {
      const complete = document.readyState !== 'loading' || !!item.nextElementSibling;
      let entry = data.get(item);
      if (entry && (entry.complete || !complete) && !stale.has(item)) return entry;
      const d = page.read(item);
      const key = page.key(d);
      if (entry && entry.key === key) entry.complete = complete;
      else entry = { d, key, complete, compact: null, placedAt: 0, repeats: 0 };
      data.set(item, entry);
      stale.delete(item);
      return entry;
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
        // The page may be done by then without changing the item again.
        entry.wait = Math.min((entry.wait || 1000) * 2, 60000);
        entry.retry = setTimeout(() => {
          entry.retry = null;
          schedule();
        }, entry.wait);
      }
      return !entry.gaveUp;
    }

    function process(item, s) {
      const entry = entryFor(item);
      const { readable } = entry.d; // without a price there is no badge to put back
      if (entry.compact !== s.compact || (!hasRow(item) && (!readable || mayPutBack(entry)))) {
        page.placeRow(item, page.buildRow(entry.d, s));
        entry.compact = s.compact;
        entry.placedAt = Date.now();
      }
      return entry.d;
    }

    // Order

    const numberOf = (item) => Number(item.dataset.dsOrder);

    const isNumbered = (item) => !!item.dataset.dsOrder;

    /** Whether the page's own order is not the one shown. */
    function isSorted(all) {
      if (order) return order !== page.ownOrder;
      // Numbers from an older copy of this script, see removeLeftovers().
      const numbers = all.filter(isNumbered).map(numberOf);
      return numbers.some((n, i) => i > 0 && n < numbers[i - 1]);
    }

    function number(ul, all) {
      // Numbered items in another list element are a copy of the list that was there.
      const known = list === ul || all.some(isNumbered);
      const now = page.scope ? page.scope() : '';
      DS.order.number(all, known && isSorted(all), now === scope ? shown : []);
      scope = now;
      list = ul;
    }

    // Only the given items move, into the slots they held; any other child stays where it is.
    function reorder(ul, some, by) {
      const moving = new Set(some.map((i) => i.el));
      const sorted = DS.order.sortItems(some, by).map((i) => i.el);
      let i = 0;
      DS.arrange(
        ul,
        [...ul.children].map((c) => (moving.has(c) ? sorted[i++] : c)),
      );
    }

    function setStatus(s) {
      const line = strip.querySelector('.ds-status');
      const text = page.status(items, s);
      if (line.textContent !== text) line.textContent = text;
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
        const ul = find();
        if (ul && !strip) strip = page.buildStrip();
        if (strip) page.sync(s);
        if (!ul) return;
        if (!strip.isConnected) page.placeStrip(strip, ul);
        const all = itemsOf(ul);
        number(ul, all);
        for (const child of ul.children) {
          if (touched.has(child)) continue;
          touched.add(child);
          refs.push(new WeakRef(child));
        }
        items = [];
        for (const item of all) {
          const d = DS.safely(() => process(item, s), null);
          if (d) items.push({ el: item, data: d, index: numberOf(item) });
        }
        page.filter(items, s, ul);
        order = s[page.setting];
        reorder(ul, items, order);
        shown = DS.order.shown(itemsOf(ul));
        stale.clear();
        removed = false;
        setStatus(s);
      } finally {
        resume();
      }
    }

    // Undoing

    /** Takes the parts and marks of this extension out of a node and everything inside it. */
    function clean(node, sel) {
      for (const n of node.querySelectorAll('.ds-ui')) n.remove();
      const marked = [...node.querySelectorAll(sel)];
      if (node !== document && node.matches(sel)) marked.push(node);
      for (const n of marked) {
        n.classList.remove('ds-hidden', 'ds-dimmed');
        if (sel === MARKED_SEL) delete n.dataset.dsOrder;
      }
    }

    // Remove everything this extension added, for when it is switched off.
    function cleanup() {
      page.stop();
      DS.popover.close(false);
      if (strip) strip.remove();
      // The page can have taken the list out for a moment, or single items for longer.
      const ul = find() || list;
      const all = ul ? itemsOf(ul) : [];
      if (list || all.some(isNumbered)) {
        number(ul, all);
        reorder(
          ul,
          all.map((item) => ({ el: item, index: numberOf(item) })),
          page.ownOrder,
        );
      }
      clean(document, MARKED_SEL);
      if (ul) clean(ul, MARKED_SEL);
      for (const ref of refs) {
        const child = ref.deref();
        if (child && !child.isConnected) clean(child, MARKED_SEL);
      }
      list = null;
      order = null;
      shown = [];
      items = [];
      removed = false;
      // The page's changes are not seen from here on, so everything is read again when switched on.
      data = new WeakMap();
      stale.clear();
      touched = new WeakSet();
      refs = [];
    }

    // Watching for the page's own changes

    const schedule = DS.debounce(() => DS.safely(apply), WAIT_MS);

    // The page also changes things inside an item, such as a photo or the price of another color.
    // The whole list is gone over again only when that changed what a badge shows. Items that are
    // only taken out change nothing but the count.
    const settle = DS.debounce(
      () => {
        const changed = (item) => {
          const before = data.get(item);
          const entry = DS.safely(() => entryFor(item), null);
          return entry !== before || (entry && entry.d.readable && !hasRow(item));
        };
        const inPage = [...stale].filter((item) => item.isConnected);
        if (inPage.filter(changed).length) {
          DS.safely(apply);
          return;
        }
        stale.clear();
        if (removed) recount();
      },
      WAIT_MS,
      1000,
    );

    // The numbers and the order are left alone: the page may be about to put the items back.
    function recount() {
      onMutations(observer.takeRecords());
      pause();
      items = items.filter((i) => i.el.parentElement === list);
      removed = false;
      DS.safely(() => setStatus(DS.settings.get()));
      resume();
    }

    function markStale(records) {
      let found = false;
      let item = null;
      for (const { target } of records) {
        // Most changes are in the same item as the one before, and closest() is slow.
        if (item && item.contains(target)) continue;
        item = (target.nodeType === 1 ? target : target.parentElement)?.closest(page.itemSel);
        if (!item || !data.has(item)) continue;
        stale.add(item);
        found = true;
      }
      return found;
    }

    function relevant(node) {
      if (node.nodeType !== 1 || node.classList.contains('ds-ui')) return false;
      const sel = page.listSel + ',' + page.itemSel;
      return node.matches(sel) || !!node.querySelector(sel);
    }

    function onMutations(records) {
      if (markStale(records)) settle();
      if (strip && !strip.isConnected && find()) {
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
        if (r.target === list && !removed) {
          removed = [...r.removedNodes].some((n) => n.nodeType === 1 && n.matches(page.itemSel));
          if (removed) settle();
        }
      }
    }

    function pause() {
      if (!observer) return;
      markStale(observer.takeRecords());
      observer.disconnect();
    }

    function resume() {
      if (!observer) return;
      observer.observe(document.documentElement, { childList: true, subtree: true });
      // Inside the list, the page can also change the text of a price, or show another one that was
      // there but hidden. A new list element is watched from the apply() that its arrival causes.
      const ul = find();
      if (ul) {
        observer.observe(ul, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'data-price'],
        });
      }
    }

    /**
     * When the browser updates the add-on, the new copy of this script starts in pages that still
     * hold what the old copy added, and nothing in there works any more. Only the order numbers are
     * still of use: the list may be sorted.
     */
    function removeLeftovers() {
      clean(document, '.ds-hidden, .ds-dimmed');
    }

    function start() {
      if (observer) return;
      removeLeftovers();
      observer = new MutationObserver(onMutations);
      DS.settings.onChange(apply);
      apply();
    }

    return {
      start,
      apply,
      find,
      itemsOf,
      /** The facts of an item that was read, or null. */
      factsOf: (item) => (data.has(item) ? data.get(item).d : null),
    };
  }

  DS.list = { create };
})(globalThis);
