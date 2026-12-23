'use strict';

// Packages are the same byte for byte on every run, with fixed timestamps.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..', '..');
const dist = path.join(root, 'dist');
const { version } = require('../../package.json');
const zips = [`discount-sorter-${version}-firefox.zip`, `discount-sorter-${version}-chrome.zip`];

const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const run = () =>
  execFileSync(process.execPath, [path.join(root, 'scripts', 'package.js')], { cwd: root });

/** Names and DOS date/time of each entry in the central directory. */
function entries(file) {
  const buf = fs.readFileSync(file);
  const out = [];
  let i = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(i + 10);
  let p = buf.readUInt32LE(i + 16);
  for (let n = 0; n < count; n++) {
    const time = buf.readUInt16LE(p + 12);
    const date = buf.readUInt16LE(p + 14);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    out.push({ name: buf.toString('utf8', p + 46, p + 46 + nameLen), time, date });
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

test('packaging twice gives identical zips with fixed timestamps', () => {
  run();
  const first = zips.map((z) => hash(path.join(dist, z)));
  run();
  const second = zips.map((z) => hash(path.join(dist, z)));
  assert.deepEqual(second, first);
  for (const z of zips) {
    const list = entries(path.join(dist, z));
    assert.ok(list.some((e) => e.name === 'manifest.json'));
    assert.ok(list.some((e) => e.name === 'lib/price.js'));
    assert.ok(!list.some((e) => /manifest\.(firefox|chrome)\.json|icon\.svg/.test(e.name)));
    for (const e of list) {
      assert.equal(e.date, ((2026 - 1980) << 9) | (12 << 5) | 3, e.name);
      assert.equal(e.time, 12 << 11, e.name);
    }
  }
});

test('packaging removes the zips of other versions, and nothing else', () => {
  fs.mkdirSync(dist, { recursive: true });
  const old = path.join(dist, 'discount-sorter-0.0.1-firefox.zip');
  const other = path.join(dist, 'other.zip');
  fs.writeFileSync(old, '');
  fs.writeFileSync(other, '');
  run();
  const left = fs.readdirSync(dist).filter((f) => f.endsWith('.zip'));
  fs.rmSync(other);
  assert.deepEqual(left.sort(), [...zips, 'other.zip'].sort());
});

test('the version is the same everywhere', () => {
  // `npm version <x> --no-git-tag-version` changes them all.
  const lock = require('../../package-lock.json');
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  assert.equal(require('../../src/manifest.firefox.json').version, version);
  assert.equal(require('../../src/manifest.chrome.json').version, version);
});

test('each package has its own manifest version', () => {
  run();
  const ff = JSON.parse(fs.readFileSync(path.join(dist, 'firefox', 'manifest.json'), 'utf8'));
  const cr = JSON.parse(fs.readFileSync(path.join(dist, 'chrome', 'manifest.json'), 'utf8'));
  assert.equal(ff.manifest_version, 2);
  assert.equal(cr.manifest_version, 3);
  assert.equal(ff.version, version);
  assert.equal(cr.version, version);
  assert.deepEqual(ff.content_scripts, cr.content_scripts);
});

test('the userscript holds every content file, in order, with its header', () => {
  run();
  const text = fs.readFileSync(path.join(dist, 'discount-sorter.user.js'), 'utf8');
  assert.match(text, /^\/\/ ==UserScript==/);
  assert.equal(text.match(/@version\s+(\S+)/)[1], version);
  assert.match(text, /@match\s+https:\/\/www\.amazon\.co\.uk\/\*/);
  const manifest = require('../../src/manifest.firefox.json');
  let last = -1;
  for (const file of manifest.content_scripts[0].js) {
    const at = text.indexOf('  // ' + file + '\n');
    assert.ok(at > last, file);
    last = at;
  }
});
