'use strict';

// Runs once before the browser tests, however they are started.

const { packageAll } = require('../../scripts/package.js');
const { skipReason } = require('./firefox.js');

module.exports = () => {
  // dist/ always holds the code that is in src/ now.
  packageAll();
  const reason = skipReason();
  if (reason) console.log(`\n${reason}`);
};
