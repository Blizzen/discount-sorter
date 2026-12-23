'use strict';

// Runs once before the browser tests, however they are started.

const { packageAll } = require('../../scripts/package.js');

module.exports = () => {
  // dist/ always holds the code that is in src/ now.
  packageAll();
};
