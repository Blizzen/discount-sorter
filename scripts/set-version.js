'use strict';

// Writes the version from package.json into both manifests. `npm version` runs this after it
// has changed package.json and package-lock.json.

const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../package.json');

for (const name of ['manifest.firefox.json', 'manifest.chrome.json']) {
  const file = path.resolve(__dirname, '..', 'src', name);
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, text.replace(/^( {2}"version": )".*"/m, `$1"${version}"`));
}
