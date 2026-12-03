'use strict';

const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'test/e2e',
  timeout: 30000,
  workers: 1,
  reporter: [['list']],
  projects: [
    { name: 'chromium-extension', testMatch: /extension\..*\.spec\.js$/ },
    { name: 'firefox-userscript', testMatch: /userscript\..*\.spec\.js$/ },
  ],
});
