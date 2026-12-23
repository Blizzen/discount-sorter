'use strict';

// Runs the real Firefox add-on. Playwright cannot load it, so this drives an ordinary Firefox
// over WebDriver BiDi, the remote control built into it. Every request is answered from
// test/fixtures or refused.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { answerFor, failOn } = require('./helpers.js');

const addon = path.resolve(__dirname, '..', '..', 'dist', 'firefox');
const addonId = require('../../src/manifest.firefox.json').browser_specific_settings.gecko.id;
const uuid = '5a1ec7ed-0000-4000-8000-000000000000';
const popupUrl = `moz-extension://${uuid}/popup/popup.html`;

const binary = process.env.FIREFOX_BINARY || 'firefox';
const missing = `Cannot run "${binary}". Install Firefox 140 or later, or set FIREFOX_BINARY to the path of its program.`;
const canRun = () => spawnSync(binary, ['--version']).status === 0;

/** Why the add-on tests are skipped, or ''. A Firefox that was asked for must be there. */
const skipReason = () =>
  process.env.CI || process.env.FIREFOX_BINARY || canRun()
    ? ''
    : `Add-on tests skipped. ${missing}`;

const PREFS = {
  // A fixed address for the add-on's own pages.
  'extensions.webextensions.uuids': JSON.stringify({ [addonId]: uuid }),
  // Anything the tests do not answer goes to a closed port on this machine, not the network.
  'network.proxy.type': 1,
  'network.proxy.http': '127.0.0.1',
  'network.proxy.http_port': 9,
  'network.proxy.ssl': '127.0.0.1',
  'network.proxy.ssl_port': 9,
  'network.proxy.failover_direct': false,
  'network.proxy.allow_bypass': false,
  // The pop-up page is an ordinary tab here, and has to be able to close itself.
  'dom.allow_scripts_to_close_windows': true,
  // Firefox's own checks for a connection would only keep trying.
  'network.captive-portal-service.enabled': false,
  'network.connectivity-service.enabled': false,
};

/** Resolves with the address Firefox prints once it can be controlled. */
function listening(child) {
  return new Promise((resolve, reject) => {
    let output = '';
    const fail = (why) => {
      clearTimeout(timer);
      reject(new Error(`Firefox ${why}: ${output.slice(-500)}`));
    };
    const timer = setTimeout(() => fail('did not start in 60 s'), 60000);
    child.once('exit', () => fail('stopped at the start'));
    child.stderr.on('data', (data) => {
      output += data;
      const match = output.match(/WebDriver BiDi listening on (ws:\S+)/);
      if (!match) return;
      clearTimeout(timer);
      resolve(match[1]);
    });
  });
}

/** Opens a BiDi connection and returns send(method, params). */
async function connect(url, onEvent) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Could not connect to Firefox'));
  });
  const waiting = new Map();
  let id = 0;
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'event') {
      onEvent(message);
      return;
    }
    const { resolve, reject } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.type === 'error') reject(new Error(`${message.error}: ${message.message}`));
    else resolve(message.result);
  };
  ws.onclose = () => waiting.forEach(({ reject }) => reject(new Error('Firefox has stopped')));
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
}

/**
 * Starts Firefox with the add-on in a new profile. resolve(url) works as in routeFixtures, and
 * may return a promise to keep a request waiting. Call close() when done: it fails when there was
 * an error in our code. A test that causes one on purpose takes it out with takeErrors().
 * Firefox does not tell about errors in the toolbar pop-up; the Chromium tests notice those.
 */
async function launchAddon(resolve) {
  if (!canRun()) throw new Error(missing);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-firefox-'));
  const prefs = Object.entries(PREFS).map(
    ([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`,
  );
  fs.writeFileSync(path.join(profile, 'user.js'), prefs.join(''));
  const args = ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port=0'];
  const child = spawn(binary, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    // Without this, newer versions refuse to open the add-on's own pop-up page.
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
  });
  const stopped = new Promise((done) => child.once('close', done));
  const kill = () => {
    child.kill('SIGKILL');
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10 });
  };
  process.once('exit', kill);
  const stop = async () => {
    child.kill('SIGKILL');
    await stopped;
    kill();
    process.off('exit', kill);
  };

  const log = [];
  const errors = [];
  let send;

  async function answer({ request: { request, url } }) {
    if (!/^https?:/.test(url)) return send('network.continueRequest', { request });
    log.push(url);
    const found = await answerFor(url, resolve);
    if (!found) return send('network.failRequest', { request });
    const type = { type: 'string', value: 'text/html; charset=utf-8' };
    return send('network.provideResponse', {
      request,
      statusCode: found.status,
      reasonPhrase: '',
      headers: [{ name: 'content-type', value: type }],
      body: { type: 'base64', value: Buffer.from(found.body).toString('base64') },
    });
  }

  /** Installs the add-on, or updates it: Firefox then starts the new copy in the open tabs. */
  const install = () =>
    send('webExtension.install', { extensionData: { type: 'path', path: addon } });

  /** Notes the errors in our code: warnings from DS.report, and errors that nothing caught. */
  function noteError({ type, level, text, stackTrace }) {
    if (type === 'console') {
      if (text.startsWith('Discount Sorter:')) errors.push(text);
    } else if (level === 'error') {
      const frames = stackTrace ? stackTrace.callFrames : [];
      const at = frames.map((f) => `\n    at ${f.functionName} (${f.url}:${f.lineNumber + 1})`);
      errors.push(text + at.join(''));
    }
  }

  /** Opens an address in a new tab. */
  async function open(url) {
    const { context } = await send('browsingContext.create', { type: 'tab' });
    await send('browsingContext.navigate', { context, url, wait: 'complete' });

    /** Runs a function in the page. Arguments and result are copied as JSON. */
    async function run(fn, ...args) {
      const { result, exceptionDetails } = await send('script.evaluate', {
        expression: `JSON.stringify((${fn})(...${JSON.stringify(args)}))`,
        target: { context },
        awaitPromise: false,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return result.value && JSON.parse(result.value);
    }

    return {
      run,
      goto: (address) =>
        send('browsingContext.navigate', { context, url: address, wait: 'complete' }),
      /** Goes back or forward by a number of pages. */
      go: (delta) => send('browsingContext.traverseHistory', { context, delta }),
      reload: () => send('browsingContext.reload', { context, wait: 'complete' }),
      /** The text of the first match, or null. */
      text: (selector) => run((s) => document.querySelector(s)?.textContent ?? null, selector),
      /** Clicks the first match that has the text. */
      click: (selector, text = '') =>
        run(
          (s, t) =>
            [...document.querySelectorAll(s)].find((n) => n.textContent.includes(t)).click(),
          selector,
          text,
        ),
    };
  }

  try {
    send = await connect((await listening(child)) + '/session', ({ method, params }) => {
      if (method === 'log.entryAdded') noteError(params);
      if (method !== 'network.beforeRequestSent' || !params.isBlocked) return;
      answer(params).catch((err) => {
        // A page that goes away takes its requests with it, so an answer can come too late.
        if (!/no such request|has stopped/.test(err.message)) console.error(err);
      });
    });
    await send('session.new', { capabilities: {} });
    await send('session.subscribe', { events: ['network.beforeRequestSent', 'log.entryAdded'] });
    await send('network.addIntercept', { phases: ['beforeRequestSent'] });
    await install();
  } catch (err) {
    await stop();
    throw err;
  }
  const close = async () => {
    await stop();
    failOn(errors);
  };
  return { open, close, log, install, takeErrors: () => errors.splice(0) };
}

module.exports = { launchAddon, skipReason, popupUrl };
