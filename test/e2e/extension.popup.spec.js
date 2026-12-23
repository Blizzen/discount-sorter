'use strict';

const { test, expect } = require('@playwright/test');
const { routeFixtures, launchExtension, extensionId } = require('./helpers.js');
const { version } = require('../../package.json');

const M = '−';
let context;
let popup;
let search;

test.beforeEach(async () => {
  const launched = await launchExtension();
  context = launched.context;
  await routeFixtures(context);
  search = await context.newPage();
  await search.goto('https://www.amazon.com/s?k=desk+lamp');
  await expect(search.locator('.ds-strip')).toBeVisible();
  const id = await extensionId(context);
  popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup/popup.html`);
});

test.afterEach(async () => {
  await context.close();
});

test('shows first-run settings, version and the report link', async () => {
  await expect(popup.getByLabel('Show badges and controls on Amazon')).toBeChecked();
  await expect(popup.getByLabel('Order search results by')).toHaveValue('amazon');
  await expect(popup.getByLabel('Hide sponsored results')).toBeChecked();
  await expect(popup.getByLabel('Compact badges')).not.toBeChecked();
  await expect(popup.locator('#version')).toHaveText(`Version ${version}.`);
  await expect(popup.getByRole('link', { name: 'Report a problem' })).toHaveAttribute(
    'href',
    'https://github.com/Blizzen/discount-sorter/issues',
  );
});

test('compact badges and on/off apply to open Amazon tabs', async () => {
  await popup.getByLabel('Compact badges').check();
  await expect(search.locator('[data-asin="B0TEST0002"] .ds-badge')).toHaveText(`${M}33%`);
  await popup.getByLabel('Show badges and controls on Amazon').uncheck();
  await expect(search.locator('.ds-ui')).toHaveCount(0);
  await expect(search.locator('[data-asin="B0TEST0004"]')).toBeVisible();
  await popup.getByLabel('Show badges and controls on Amazon').check();
  await expect(search.locator('.ds-strip')).toBeVisible();
});

test('says so when a choice could not be saved', async () => {
  const status = popup.locator('#saved');
  await popup.getByLabel('Compact badges').check();
  await expect(status).toHaveText('Saved.');
  await popup.evaluate(() => {
    const { writeSettings } = globalThis.DS.env;
    globalThis.DS.env.writeSettings = async () => {
      globalThis.DS.env.writeSettings = writeSettings;
      throw new Error('too many writes');
    };
  });
  await popup.getByLabel('Compact badges').uncheck();
  await expect(status).toHaveText('Could not save. Try again in a minute.');
  await popup.getByLabel('Hide sponsored results').uncheck();
  await expect(status).toHaveText('Saved.');
  // The refused choice did not reach the open tab, and is not sent later.
  await expect(search.locator('[data-asin="B0TEST0002"] .ds-badge')).toHaveText(`${M}33%`);
});

test('defaults set here show in the strip, and reset restores first-run settings', async () => {
  await popup.getByLabel('Order search results by').selectOption('pct');
  await expect(search.getByLabel('Order these results')).toHaveValue('pct');
  await popup.getByRole('button', { name: 'Reset to first-run settings' }).click();
  await expect(popup.getByLabel('Order search results by')).toHaveValue('amazon');
  await expect(search.getByLabel('Order these results')).toHaveValue('amazon');
});
