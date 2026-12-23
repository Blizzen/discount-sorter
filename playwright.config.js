'use strict';

const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'test/e2e',
  globalSetup: require.resolve('./test/e2e/global-setup.js'),
  timeout: 30000,
  fullyParallel: true,
  workers: '100%',
  // The report is for CI, which keeps it when a test fails.
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: { trace: process.env.CI ? 'retain-on-failure' : 'off' },
  projects: [
    { name: 'chromium-extension', testMatch: /extension\..*\.spec\.js$/ },
    { name: 'firefox-userscript', testMatch: /userscript\..*\.spec\.js$/ },
    { name: 'firefox-addon', testMatch: /addon\..*\.spec\.js$/ },
  ],
});
