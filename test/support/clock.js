'use strict';

// A stand-in for the clock, so tests that wait for the extension's timers take no real time.

const { mock } = require('node:test');

const STEP = 10;

/** Stops the clock for the rest of the test file. Returns wait(ms), which moves it on. */
function stopClock() {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  return async function wait(ms) {
    let left = ms;
    do {
      mock.timers.tick(Math.min(STEP, left));
      left -= STEP;
      // Promises and mutation observers run between two timers, as in a browser.
      await new Promise((resolve) => setImmediate(resolve));
    } while (left > 0);
  };
}

module.exports = { stopClock };
