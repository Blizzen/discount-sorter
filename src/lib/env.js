// Browser differences in one place: settings storage and same-origin page requests.
// Firefox and Chrome use extension storage, which the browser syncs; the userscript uses its
// script manager's storage.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  const KEY = 'settings';

  function extensionApi() {
    if (typeof browser !== 'undefined' && browser.storage) return browser;
    if (typeof chrome !== 'undefined' && chrome.storage) return chrome;
    return null;
  }

  function gm() {
    return typeof GM !== 'undefined' && GM && typeof GM.getValue === 'function' ? GM : null;
  }

  /** What is stored, or no settings if it was never settings, such as damaged text. */
  function asSettings(value) {
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        return {};
      }
    }
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  /** The stored settings as they are. Fails if they cannot be read, so nobody saves over them. */
  async function readSettings() {
    const api = extensionApi();
    if (api) {
      const got = await api.storage.sync.get(KEY);
      return asSettings(got && got[KEY]);
    }
    const g = gm();
    if (g) {
      return asSettings(await g.getValue(KEY, '{}'));
    }
    // The extension was updated or removed while the page stayed open.
    throw new Error('No settings storage');
  }

  async function writeSettings(value) {
    const api = extensionApi();
    if (api) {
      await api.storage.sync.set({ [KEY]: value });
      return;
    }
    const g = gm();
    if (!g) throw new Error('No settings storage');
    await g.setValue(KEY, JSON.stringify(value));
  }

  /**
   * Calls back with the new settings when they change, also after this page's own writes.
   * Returns whether there are such events: a userscript has none.
   */
  function onSettingsChanged(callback) {
    const api = extensionApi();
    if (!api || !api.storage.onChanged) return false;
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes[KEY]) callback(asSettings(changes[KEY].newValue));
    });
    return true;
  }

  /**
   * Requests a page from the store the user is on, with the user's own session, like the page
   * itself would. Any other address is refused.
   */
  async function fetchSameOrigin(url, options = {}) {
    const target = new URL(url, location.href);
    if (target.origin !== location.origin) throw new Error('Only same-site requests are allowed');
    // In Firefox, content.fetch sends the request as the page does.
    const pageFetch =
      typeof content !== 'undefined' && content && typeof content.fetch === 'function'
        ? content.fetch.bind(content)
        : fetch;
    const res = await pageFetch(target.href, {
      credentials: 'same-origin',
      signal: options.signal,
      headers: { Accept: 'text/html' },
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, url: res.url || target.href, text };
  }

  function parseHtml(text) {
    return new DOMParser().parseFromString(text, 'text/html');
  }

  /** Adds the stylesheet when running as a userscript; the extension loads it from the manifest. */
  function injectStyles() {
    const css = DS.userscript && DS.userscript.css;
    if (!css || document.getElementById('ds-userscript-style')) return;
    const style = document.createElement('style');
    style.id = 'ds-userscript-style';
    style.textContent = css;
    (document.head || document.documentElement).append(style);
  }

  DS.env = {
    readSettings,
    writeSettings,
    onSettingsChanged,
    fetchSameOrigin,
    parseHtml,
    injectStyles,
  };
})(globalThis);
