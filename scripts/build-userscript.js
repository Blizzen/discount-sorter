'use strict';

// Assembles dist/discount-sorter.user.js from the same files the extension loads, in the same
// order. The userscript is not a store package, so joining files here is fine.

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const dist = path.join(root, 'dist');
const pkg = require('../package.json');
const manifest = require('../src/manifest.firefox.json');

const FILE_NAME = 'discount-sorter.user.js';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function indent(text) {
  return text
    .split('\n')
    .map((line) => (line ? '    ' + line : line))
    .join('\n');
}

function header() {
  const lines = [
    ['name', 'Discount Sorter'],
    ['namespace', 'https://github.com/Blizzen/discount-sorter'],
    ['version', pkg.version],
    ['description', pkg.description + ' Not affiliated with or endorsed by Amazon.'],
    ['author', 'Blizzen'],
    ['license', 'MIT'],
    ['homepageURL', 'https://github.com/Blizzen/discount-sorter'],
    ['supportURL', 'https://github.com/Blizzen/discount-sorter/issues'],
  ];
  for (const match of manifest.content_scripts[0].matches) lines.push(['match', match]);
  lines.push(['grant', 'GM.getValue'], ['grant', 'GM.setValue'], ['run-at', 'document-end']);
  lines.push(['noframes', '']);
  const width = Math.max(...lines.map(([k]) => k.length)) + 2;
  return [
    '// ==UserScript==',
    ...lines.map(([k, v]) => ('// @' + k.padEnd(width) + v).trimEnd()),
    '// ==/UserScript==',
  ].join('\n');
}

function buildUserscript() {
  const cs = manifest.content_scripts[0];
  const css = cs.css.map((f) => read(path.join(src, f))).join('\n');
  const parts = [
    header(),
    '',
    '(function () {',
    "  'use strict';",
    '  // Shared state for the files below. Each file sees it as globalThis, so nothing is',
    '  // added to the page.',
    '  const scope = { DS: { userscript: { css: ' + JSON.stringify(css) + ' } } };',
  ];
  for (const file of cs.js) {
    parts.push(
      '',
      '  // ' + file,
      '  (function (globalThis) {',
      indent(read(path.join(src, file))),
    );
    parts.push('  })(scope);');
  }
  parts.push('})();', '');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, FILE_NAME), parts.join('\n'));
  return FILE_NAME;
}

if (require.main === module) {
  console.log('dist/' + buildUserscript());
}

module.exports = { buildUserscript };
