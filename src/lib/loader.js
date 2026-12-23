// Loads more pages from the store the shopper is on, for "Add next 3 pages" and "Load the whole
// list". PRIVACY.md promises how: only when asked, one at a time, 1 to 3 seconds apart, and no
// further at a captcha or sign-in page.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el } = DS;

  /**
   * Asks for one page, which must hold something that matches needs. Resolves to { doc }, or to
   * { reason }: 'captcha', 'signin', 'error' (the request failed) or 'unreadable' (another page
   * came back). Throws what should not happen, such as the address of another site.
   */
  async function page(url, needs, signal) {
    const res = await DS.env.fetchSameOrigin(url, { signal });
    if (!res) return { reason: 'error' };
    const doc = DS.env.parseHtml(res.text);
    const blocked = DS.history.blockedReason(doc, res.url);
    if (blocked) return { reason: blocked };
    if (!res.ok) return { reason: 'error' };
    return doc.querySelector(needs) ? { doc } : { reason: 'unreadable' };
  }

  let lastEnd = 0; // when the last request ended, also one of an earlier run

  /**
   * Loads up to max pages, one after the other, until signal is aborted.
   *   still()   whether the page still shows the same search or list
   *   next()    the address to ask for now, or null when there is none
   *   needs     see page()
   *   add(doc)  puts a loaded page into this one; returns a reason to stop, or nothing to go on
   * Resolves to the reason it stopped: 'done', 'cancelled', 'moved' (still() said no), one from
   * page() or one from add(). An unexpected error is reported and gives 'error'.
   */
  async function pages({ max, signal, still, next, needs, add }) {
    try {
      for (let i = 0; i < max; i++) {
        // A new click right after the last request waits as well, for what is left of a second.
        const pause = i ? 1000 + Math.random() * 2000 : Math.min(1000, lastEnd + 1000 - Date.now());
        signal.throwIfAborted();
        if (pause > 0) await DS.sleep(pause, signal);
        if (!still()) return 'moved';
        const url = next();
        if (!url) break;
        const { doc, reason } = await page(url, needs, signal).finally(() => {
          lastEnd = Date.now();
        });
        signal.throwIfAborted();
        if (reason) return reason;
        if (!still()) return 'moved';
        const stop = await add(doc);
        if (stop) return stop;
      }
      return 'done';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      DS.report(err);
      return 'error';
    }
  }

  /**
   * The line in area that tells how the loading goes. It stays the same element, so focus stays on
   * Cancel and screen readers hear each step.
   */
  function progress(area, cancel) {
    const line = el('p', { role: 'status' });
    const button = el(
      'button',
      { type: 'button', className: 'ds-button', on: { click: cancel } },
      'Cancel',
    );
    const box = el('div', { className: 'ds-progress' }, line);
    const show = (text) => {
      if (line.textContent !== text) line.textContent = text;
      if (box.parentNode !== area) area.replaceChildren(box);
    };
    return {
      /** Shows a step, with the Cancel button. The first one takes focus there. */
      say(text) {
        show(text);
        if (button.parentNode) return;
        box.append(button);
        button.focus();
      },
      /**
       * Says how it ended, with an optional link. Focus on Cancel goes on to the given button, or
       * to the link when that is disabled.
       */
      end(text, start, link = null) {
        const onCancel = document.activeElement === button;
        button.remove();
        line.className = 'ds-scan-note';
        show(text);
        if (link) line.append(link);
        const target = start.disabled ? link : start;
        if (onCancel && target) target.focus({ preventScroll: true });
      },
    };
  }

  DS.loader = { page, pages, progress };
})(globalThis);
