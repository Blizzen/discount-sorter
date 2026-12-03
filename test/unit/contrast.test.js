'use strict';

// Every text color in the stylesheets meets WCAG AA (4.5:1) against its background.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = path.resolve(__dirname, '..', '..', 'src');

function luminance(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

function rules(css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const decls = {};
    for (const part of m[2].split(';')) {
      const i = part.indexOf(':');
      if (i > 0) decls[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    out.push({ selector: m[1].trim(), decls });
  }
  return out;
}

function check(file, fallbackBackground) {
  const css = fs.readFileSync(path.join(src, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const all = rules(css);
  const vars = {};
  for (const r of all) {
    for (const [k, v] of Object.entries(r.decls)) if (k.startsWith('--')) vars[k] = v;
  }
  const resolve = (v) => (v || '').replace(/var\((--[\w-]+)\)/g, (_, name) => vars[name] || '');
  const pairs = [];
  for (const r of all) {
    if (r.selector.startsWith('@')) continue;
    const color = resolve(r.decls.color);
    if (!/^#[0-9a-f]{3,6}$/i.test(color)) continue;
    let bg = resolve(r.decls.background || r.decls['background-color']);
    if (!/^#[0-9a-f]{3,6}$/i.test(bg)) bg = fallbackBackground;
    pairs.push({ selector: r.selector, color, bg, ratio: contrast(color, bg) });
  }
  return pairs;
}

for (const [file, bg] of [
  ['content.css', '#ffffff'],
  ['popup/popup.css', '#ffffff'],
]) {
  test(`${file}: text contrast is at least 4.5:1`, () => {
    const pairs = check(file, bg);
    assert.ok(pairs.length > 5, 'found color rules');
    for (const p of pairs) {
      assert.ok(p.ratio >= 4.5, `${p.selector}: ${p.color} on ${p.bg} is ${p.ratio.toFixed(2)}:1`);
    }
  });
}

test('muted text also passes on the strip background', () => {
  assert.ok(contrast('#4a5050', '#f5f8f8') >= 4.5);
  assert.ok(contrast('#0b5f8a', '#f5f8f8') >= 4.5);
  assert.ok(contrast('#12706a', '#f5f8f8') >= 4.5);
});
