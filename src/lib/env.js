// Browser differences in one place: settings storage and same-origin page requests.
// Firefox and Chrome use extension storage, which the browser syncs; the userscript uses its
// script manager's storage.
(function (root) {
  'use strict';
  const DS = (root.DS = root.DS || {});

  /** Where 1.0 kept all settings in one object. It is only read, never changed. */
  const OLD_KEY = 'settings';

  function extensionApi() {
    if (typeof browser !== 'undefined' && browser.storage) return browser;
    if (typeof chrome !== 'undefined' && chrome.storage) return chrome;
    return null;
  }

  function gm() {
    return typeof GM !== 'undefined' && GM && typeof GM.getValue === 'function' ? GM : null;
  }

  /** The object 1.0 stored, or nothing if it is damaged. The userscript kept it as JSON text. */
  function oldSettings(value) {
    try {
      return typeof value === 'string' ? JSON.parse(value) : value;
    } catch {
      return null;
    }
  }

  /** The stored values of these settings. One without a value of its own has the value from 1.0. */
  async function readSettings(names) {
    const keys = [...names, OLD_KEY];
    const api = extensionApi();
    const g = gm();
    let stored = {};
    if (api) {
      stored = await api.storage.sync.get(keys);
    } else if (g) {
      const values = await Promise.all(keys.map((key) => g.getValue(key)));
      keys.forEach((key, i) => (stored[key] = values[i]));
    } else {
      // The extension was updated or removed while the page stayed open.
      throw new Error('No settings storage');
    }
    const settings = { ...oldSettings(stored[OLD_KEY]) };
    for (const name of names) if (stored[name] !== undefined) settings[name] = stored[name];
    return settings;
  }

  /** Stores each setting under its own name. */
  async function writeSettings(settings) {
    const api = extensionApi();
    const g = gm();
    if (api) await api.storage.sync.set(settings);
    else if (g) {
      await Promise.all(Object.entries(settings).map(([key, value]) => g.setValue(key, value)));
    } else throw new Error('No settings storage');
  }

  /** Calls back when stored settings change, also after this page's own writes. */
  function onSettingsChanged(callback) {
    const api = extensionApi();
    if (!api || !api.storage.onChanged) return;
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync') callback();
    });
  }

  /**
   * Requests a page from the store the user is on, with the user's own session, like the page
   * itself would. Any other address is refused with an error. Resolves to null when the request
   * fails, is cancelled, or its answer cannot be read.
   */
  async function fetchSameOrigin(url, options = {}) {
    const target = new URL(url, location.href);
    if (target.origin !== location.origin) throw new Error('Only same-site requests are allowed');
    // In Firefox, content.fetch sends the request as the page does.
    const pageFetch =
      typeof content !== 'undefined' && content && typeof content.fetch === 'function'
        ? content.fetch.bind(content)
        : fetch;
    try {
      const res = await pageFetch(target.href, {
        mode: 'same-origin', // Also when the store sends the request on to another site.
        credentials: 'same-origin',
        signal: options.signal,
        headers: { Accept: 'text/html' },
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, url: res.url || target.href, text };
    } catch {
      return null;
    }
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
