// A small pop-up over the page. Nothing moves when it opens; Esc or a click elsewhere closes
// it, and focus goes back to the button that opened it.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});
  const { el } = DS;

  let active = null;

  function close(returnFocus = true) {
    if (!active) return;
    const { box, anchor, cleanup } = active;
    active = null;
    cleanup();
    box.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (returnFocus && anchor.isConnected) anchor.focus();
  }

  function position(box, anchor) {
    const r = anchor.getBoundingClientRect();
    const width = Math.min(340, document.documentElement.clientWidth - 16);
    box.style.width = width + 'px';
    let left = r.left + window.scrollX;
    const maxLeft = window.scrollX + document.documentElement.clientWidth - width - 8;
    left = Math.max(window.scrollX + 8, Math.min(left, maxLeft));
    box.style.left = left + 'px';
    box.style.top = r.bottom + window.scrollY + 6 + 'px';
  }

  /**
   * Opens a pop-up under anchor. build(titleId) returns { title, body: Node[] }.
   * Opening the same anchor again closes it.
   */
  function open(anchor, build) {
    if (active && active.anchor === anchor) {
      close();
      return;
    }
    close(false);
    const titleId = DS.uid('pop-title');
    const content = build();
    const closeButton = el(
      'button',
      { type: 'button', className: 'ds-pop-close', 'aria-label': 'Close' },
      '×',
    );
    const box = el(
      'div',
      {
        className: 'ds-ui ds-pop',
        role: 'dialog',
        'aria-labelledby': titleId,
        tabindex: '-1',
      },
      el(
        'div',
        { className: 'ds-pop-head' },
        el('h2', { id: titleId }, content.title),
        closeButton,
      ),
      el('div', { className: 'ds-pop-body' }, content.body),
    );
    document.body.append(box);
    position(box, anchor);
    anchor.setAttribute('aria-expanded', 'true');

    const onKey = (e) => {
      if (!anchor.isConnected) {
        close(false);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Tab' && box.contains(document.activeElement)) {
        // Keep Tab inside the pop-up while it is open.
        const focusable = [...box.querySelectorAll('a[href], button')];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        // The box itself has focus right after opening.
        const atStart = document.activeElement === first || document.activeElement === box;
        if (e.shiftKey && atStart) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const onPointer = (e) => {
      if (box.contains(e.target) || anchor.contains(e.target)) return;
      close(false);
    };
    const onResize = () => close(false);
    // When the page rebuilds or removes the badge, the pop-up goes too, so it never outlives
    // the button that focus would return to.
    const watcher = new MutationObserver(() => {
      if (!anchor.isConnected) close(false);
    });
    watcher.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('resize', onResize);
    closeButton.addEventListener('click', () => close());
    active = {
      box,
      anchor,
      cleanup() {
        watcher.disconnect();
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onPointer, true);
        window.removeEventListener('resize', onResize);
      },
    };
    box.focus();
    return box;
  }

  DS.popover = { open, close, isOpen: () => !!active };
})(globalThis);
