'use strict';

// Copies the hand-written extension files into dist/firefox and dist/chrome, each with its own
// manifest, and zips both with fixed timestamps. Nothing is generated or bundled.

const fs = require('node:fs');
const path = require('node:path');
const { createZip } = require('./zip.js');
const { buildUserscript } = require('./build-userscript.js');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const dist = path.join(root, 'dist');
const version = require('../package.json').version;

const TARGETS = {
  firefox: 'manifest.firefox.json',
  chrome: 'manifest.chrome.json',
};

// Source files that are not part of the extension packages.
const SKIP = new Set(['manifest.firefox.json', 'manifest.chrome.json', 'icons/icon.svg']);

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

function readText(file) {
  // Normalize line endings so a checkout with CRLF still packs identical files.
  const data = fs.readFileSync(file);
  if (/\.(png|jpg|ico)$/i.test(file)) return data;
  return Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
}

function packageTarget(name, manifestFile) {
  const outDir = path.join(dist, name);
  fs.rmSync(outDir, { recursive: true, force: true });
  const entries = [];
  for (const rel of listFiles(src)) {
    if (SKIP.has(rel)) continue;
    entries.push({ name: rel, data: readText(path.join(src, rel)) });
  }
  entries.push({ name: 'manifest.json', data: readText(path.join(src, manifestFile)) });
  for (const entry of entries) {
    const target = path.join(outDir, entry.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.data);
  }
  const zipName = `discount-sorter-${version}-${name}.zip`;
  fs.writeFileSync(path.join(dist, zipName), createZip(entries));
  return zipName;
}

function main() {
  fs.mkdirSync(dist, { recursive: true });
  // Zips of another version would be easy to upload by mistake.
  for (const file of fs.readdirSync(dist)) {
    if (/^discount-sorter-.*\.zip$/.test(file)) fs.rmSync(path.join(dist, file));
  }
  for (const [name, manifest] of Object.entries(TARGETS)) {
    const zip = packageTarget(name, manifest);
    console.log(`dist/${zip}`);
  }
  const userscript = buildUserscript();
  console.log(`dist/${userscript}`);
}

if (require.main === module) main();

module.exports = { packageAll: main };
