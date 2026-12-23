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
  function say(text) {
    $('saved').textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => {
      $('saved').textContent = '';
    }, 2500);
  }

  async function update(partial, done = 'Saved.') {
    const saving = DS.settings.save(partial);
    render(DS.settings.get());
    say((await saving) ? done : 'Could not save. Try again in a minute.');
  }

  async function main() {
    render(await DS.settings.load());
    DS.settings.watch();
    DS.settings.onChange(render);
    for (const key of CHECKS) {
      $(key).addEventListener('change', () => update({ [key]: $(key).checked }));
    }
    $('order').addEventListener('change', () => update({ order: $('order').value }));
    $('reset').addEventListener('click', () =>
      update({ ...DS.settings.DEFAULTS }, 'Back to first-run settings.'),
    );
    const api = typeof browser !== 'undefined' ? browser : chrome;
    $('version').textContent = 'Version ' + api.runtime.getManifest().version + '.';
  }

  main();
})(globalThis);
