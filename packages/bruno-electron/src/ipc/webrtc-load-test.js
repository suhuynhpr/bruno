const fs = require('fs');
const path = require('path');
const { app, ipcMain } = require('electron');
const { chromium } = require('playwright');
const { uuid } = require('../utils/common');
const { getCachedBeepWavPath } = require('../utils/webrtc-beep-wav');
const {
  PEER_CONNECTION_PROBE,
  COLLECT_STATS_IN_PAGE,
  summarizeRtpStats,
  aggregateMediaStats
} = require('../utils/webrtc-stats');

const MAX_CONCURRENCY = 50;
const DEFAULT_CALL_TIMEOUT_MS = 30000;

const runningTests = new Map();

/**
 * Loads the user-authored "call script" — a function `async (page, {callId, vars}) =>
 * {connected, connectedAtMs, error}` that drives one Playwright page through whatever
 * signaling flow the target voice system uses. Bruno can't know that protocol in advance
 * (unlike HTTP/WS, it isn't standardized), so this is the one piece the user must supply.
 */
const loadCallScript = ({ mode, code, filePath }) => {
  let exported;

  if (mode === 'file') {
    if (!filePath) {
      throw new Error('A call script file path is required.');
    }
    const resolvedPath = path.resolve(filePath);
    delete require.cache[require.resolve(resolvedPath)];
    exported = require(resolvedPath);
  } else {
    if (!code || !code.trim()) {
      throw new Error('Call script code is required.');
    }
    const module = { exports: undefined };
    // The call script runs once per test start (not per-call, not per-request), with full Node
    // access in the main process — same trust level as any other script the user authors and
    // runs locally, not sandboxed like Bruno's per-request scripting engine.
    const factory = new Function('module', 'exports', 'require', code);
    factory(module, module.exports, require);
    exported = module.exports;
  }

  if (typeof exported !== 'function') {
    throw new Error(
      'The call script must export a function: module.exports = async function placeCall(page, { callId, vars }) { ... }'
    );
  }

  return exported;
};

const withTimeout = (promise, ms, message) => {
  let timeoutHandle;
  const timeout = new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutHandle));
};

/**
 * Reads WebRTC's own media statistics off the page. Best-effort by design: a script that drove a
 * web UI rather than a raw peer connection, or one that already tore its connection down, has
 * nothing to report — and that is not a reason to fail an otherwise successful call.
 */
const collectMediaStats = async (page) => {
  try {
    const rawStats = await page.evaluate(COLLECT_STATS_IN_PAGE);
    return rawStats?.length ? summarizeRtpStats(rawStats) : null;
  } catch {
    return null;
  }
};

/**
 * Runs one call in its own BrowserContext (not its own browser process — all calls in a test
 * share one Chromium instance, which is what keeps N concurrent "calls" cheap enough to run on a
 * dev machine). The timeout wraps the user's placeCall regardless of whether their script has its
 * own timeout, so a script that never resolves can't hang the test indefinitely.
 */
const runOneCall = async ({ browser, callId, placeCall, callTimeoutMs, vars, testState, onStart }) => {
  let context;
  try {
    onStart?.(callId);
    context = await browser.newContext();
    await context.grantPermissions(['microphone']);
    // Must be installed before any page script runs, so the probe sees every peer connection the
    // call script creates.
    await context.addInitScript(PEER_CONNECTION_PROBE);
    const page = await context.newPage();
    const startedAt = Date.now();

    const result = await withTimeout(
      placeCall(page, { callId, vars }),
      callTimeoutMs,
      `Call timed out after ${callTimeoutMs}ms`
    );

    return {
      callId,
      status: result?.connected ? 'connected' : 'failed',
      connectedAtMs: result?.connectedAtMs ? result.connectedAtMs - startedAt : null,
      // Read after placeCall returns but before the context closes — this is the last moment the
      // peer connections still exist. A call that never set one up simply reports nothing.
      mediaStats: await collectMediaStats(page),
      error: result?.error || null
    };
  } catch (error) {
    return {
      callId,
      status: testState.cancelled ? 'cancelled' : error.message?.startsWith('Call timed out') ? 'timeout' : 'failed',
      connectedAtMs: null,
      mediaStats: null,
      error: testState.cancelled ? null : error.message
    };
  } finally {
    if (context) await context.close().catch(() => {});
  }
};

const runWebRtcLoadTest = async (mainWindow, { callScript, config }) => {
  const targetConcurrency = Math.min(MAX_CONCURRENCY, Math.max(1, Number(config?.targetConcurrency) || 1));
  const rampUpSeconds = Math.max(0, Number(config?.rampUpSeconds) || 0);
  const callTimeoutMs = Math.max(1000, Number(config?.callTimeoutMs) || DEFAULT_CALL_TIMEOUT_MS);

  const placeCall = loadCallScript(callScript);

  const wavPath = getCachedBeepWavPath(
    { durationSeconds: config?.audioDurationSeconds || 5 },
    path.join(app.getPath('userData'), 'webrtc-beep-cache')
  );

  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wavPath}`,
      '--use-fake-ui-for-media-stream'
    ]
  });

  const testUid = uuid();
  const testState = { cancelled: false };
  runningTests.set(testUid, testState);

  const staggerMs = rampUpSeconds > 0 ? (rampUpSeconds * 1000) / targetConcurrency : 0;

  (async () => {
    const callPromises = [];

    for (let i = 0; i < targetConcurrency; i++) {
      if (testState.cancelled) break;
      if (staggerMs > 0 && i > 0) {
        await new Promise((resolve) => setTimeout(resolve, staggerMs));
      }

      const callId = `call-${i}`;
      const onStart = (id) =>
        mainWindow.webContents.send('main:webrtc-call-progress', {
          testUid,
          result: { callId: id, status: 'connecting', connectedAtMs: null, error: null }
        });

      callPromises.push(
        runOneCall({ browser, callId, placeCall, callTimeoutMs, vars: config?.vars, testState, onStart }).then((result) => {
          mainWindow.webContents.send('main:webrtc-call-progress', { testUid, result });
          return result;
        })
      );
    }

    const results = await Promise.all(callPromises);
    runningTests.delete(testUid);
    await browser.close().catch(() => {});

    mainWindow.webContents.send('main:webrtc-load-test-done', {
      testUid,
      cancelled: testState.cancelled,
      error: null,
      summary: {
        total: results.length,
        connected: results.filter((r) => r.status === 'connected').length,
        media: aggregateMediaStats(results)
      }
    });
  })().catch(async (error) => {
    runningTests.delete(testUid);
    await browser.close().catch(() => {});
    mainWindow.webContents.send('main:webrtc-load-test-done', {
      testUid,
      cancelled: testState.cancelled,
      error: error.message,
      summary: null
    });
  });

  return { testUid };
};

const cancelWebRtcLoadTest = async (testUid) => {
  const running = runningTests.get(testUid);
  if (!running) return { cancelled: false };
  running.cancelled = true;
  return { cancelled: true };
};

/**
 * Reads a call script file's source so the renderer can show it in the inline editor for
 * review — a read-only preview alongside "file" mode, not a switch to running from that copy.
 */
const readCallScriptFile = (filePath) => {
  if (!filePath || !filePath.trim()) {
    throw new Error('No file path provided.');
  }
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`File not found: ${resolvedPath}`);
  }
  return fs.readFileSync(resolvedPath, 'utf8');
};

const registerWebRtcLoadTestIpc = (mainWindow) => {
  ipcMain.handle('renderer:run-webrtc-load-test', (event, { callScript, config }) =>
    runWebRtcLoadTest(mainWindow, { callScript, config })
  );
  ipcMain.handle('renderer:cancel-webrtc-load-test', (event, testUid) => cancelWebRtcLoadTest(testUid));
  ipcMain.handle('renderer:read-webrtc-call-script-file', (event, filePath) => readCallScriptFile(filePath));
};

module.exports = registerWebRtcLoadTestIpc;
module.exports.loadCallScript = loadCallScript;
module.exports.runOneCall = runOneCall;
module.exports.runWebRtcLoadTest = runWebRtcLoadTest;
module.exports.cancelWebRtcLoadTest = cancelWebRtcLoadTest;
module.exports.readCallScriptFile = readCallScriptFile;
