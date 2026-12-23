// Toolbar pop-up: on/off, defaults and help. Changes apply to open Amazon tabs right away.
(function (root) {
  'use strict';
  const DS = root.DS;
  const $ = (id) => document.getElementById(id);
  const CHECKS = ['enabled', 'hideSponsored', 'dim', 'compact'];

  function render(s) {
    for (const key of CHECKS) $(key).checked = s[key];
    $('order').value = s.order;
    $('defaults').disabled = !s.enabled;
  }

  let timer = null;
  function saved(text) {
    $('saved').textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => {
      $('saved').textContent = '';
    }, 2500);
  }

  async function update(partial) {
    render(await DS.settings.save(partial));
    saved('Saved.');
  }

  async function main() {
    render(await DS.settings.load());
    DS.settings.watch();
    DS.settings.onChange(render);
    for (const key of CHECKS) {
      $(key).addEventListener('change', () => update({ [key]: $(key).checked }));
    }
    $('order').addEventListener('change', () => update({ order: $('order').value }));
    $('reset').addEventListener('click', async () => {
      render(await DS.settings.save({ ...DS.settings.DEFAULTS }));
      saved('Back to first-run settings.');
    });
    const api = typeof browser !== 'undefined' ? browser : chrome;
    $('version').textContent = 'Version ' + api.runtime.getManifest().version + '.';
  }

  main();
})(globalThis);
