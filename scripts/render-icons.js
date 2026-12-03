'use strict';

// Renders src/icons/icon.svg to the PNG sizes the manifests list. Run it after changing the
// SVG; the PNG files are kept in the repository.

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const SIZES = [16, 32, 48, 96, 128];
const dir = path.resolve(__dirname, '..', 'src', 'icons');

async function main() {
  const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const size of SIZES) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      '<style>html,body{margin:0;background:transparent}svg{display:block;width:' +
        size +
        'px;height:' +
        size +
        'px}</style>' +
        svg,
    );
    await page.screenshot({
      path: path.join(dir, `icon-${size}.png`),
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size },
    });
  }
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
