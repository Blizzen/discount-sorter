'use strict';

// Fails when a project text file contains a long dash.

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'test-results', 'playwright-report']);
const TEXT =
  /\.(js|json|md|html|css|yml|yaml|txt|svg)$|^(LICENSE|\.gitignore|\.gitattributes|\.prettierignore|\.editorconfig)$/;
const LONG_DASH = String.fromCharCode(0x2014);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...walk(path.join(dir, entry.name)));
    } else if (TEXT.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

let problems = 0;
for (const file of walk(root)) {
  if (path.basename(file) === 'package-lock.json') continue;
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(root, file);
  text.split('\n').forEach((line, i) => {
    if (line.includes(LONG_DASH)) {
      console.error(`${rel}:${i + 1}: long dash`);
      problems++;
    }
  });
}

if (problems) {
  console.error(`${problems} problem(s) found`);
  process.exit(1);
}
console.log('Text check passed');
