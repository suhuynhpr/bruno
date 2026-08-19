jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/userData') },
  ipcMain: { handle: jest.fn() }
}));

jest.mock('../utils/common', () => {
  let counter = 0;
  return { uuid: jest.fn(() => `test-uid-${++counter}`) };
});

jest.mock('../utils/webrtc-beep-wav', () => ({
  getCachedBeepWavPath: jest.fn(() => '/tmp/userData/webrtc-beep-cache/beep-abc123.wav')
}));

const makeFakePage = (stats = []) => ({ evaluate: jest.fn().mockResolvedValue(stats) });

const makeFakeContext = (page) => ({
  grantPermissions: jest.fn().mockResolvedValue(undefined),
  addInitScript: jest.fn().mockResolvedValue(undefined),
  newPage: jest.fn().mockResolvedValue(page),
  close: jest.fn().mockResolvedValue(undefined)
});

const makeFakeBrowser = (contexts) => {
  let callIndex = 0;
  return {
    newContext: jest.fn().mockImplementation(() => Promise.resolve(contexts[callIndex++] ?? contexts[contexts.length - 1])),
    close: jest.fn().mockResolvedValue(undefined)
  };
};

jest.mock('playwright', () => ({
  chromium: { launch: jest.fn() }
}));

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const {
  loadCallScript,
  runOneCall,
  runWebRtcLoadTest,
  readCallScriptFile
} = require('./webrtc-load-test');

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

describe('loadCallScript', () => {
  it('loads an inline script that exports a function', () => {
    const fn = loadCallScript({ mode: 'inline', code: 'module.exports = async function placeCall() { return { connected: true }; };' });
    expect(typeof fn).toBe('function');
  });

  it('throws when inline code is empty', () => {
    expect(() => loadCallScript({ mode: 'inline', code: '  ' })).toThrow('Call script code is required');
  });

  it('throws when inline code does not export a function', () => {
    expect(() => loadCallScript({ mode: 'inline', code: 'module.exports = 42;' })).toThrow('must export a function');
  });

  it('throws when file mode has no filePath', () => {
    expect(() => loadCallScript({ mode: 'file' })).toThrow('file path is required');
  });
});

describe('readCallScriptFile', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webrtc-call-script-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns the file contents so the renderer can preview it in the inline editor', () => {
    const filePath = path.join(tmpDir, 'call-script.js');
    fs.writeFileSync(filePath, 'module.exports = async function placeCall() {};');

    expect(readCallScriptFile(filePath)).toBe('module.exports = async function placeCall() {};');
  });

  it('throws when the path is empty', () => {
    expect(() => readCallScriptFile('')).toThrow('No file path provided');
  });

  it('throws when the file does not exist', () => {
    expect(() => readCallScriptFile(path.join(tmpDir, 'missing.js'))).toThrow('File not found');
  });
});

describe('runOneCall', () => {
  it('reports a connected call using the script\'s returned timing', async () => {
    const page = makeFakePage();
    const context = makeFakeContext(page);
    const browser = makeFakeBrowser([context]);
    const placeCall = jest.fn().mockResolvedValue({ connected: true, connectedAtMs: Date.now() + 5 });

    const result = await runOneCall({ browser, callId: 'call-0', placeCall, callTimeoutMs: 1000, testState: { cancelled: false } });

    expect(result.callId).toBe('call-0');
    expect(result.status).toBe('connected');
    expect(context.close).toHaveBeenCalled();
  });

  it('reports failed when the script resolves without connecting', async () => {
    const context = makeFakeContext(makeFakePage());
    const browser = makeFakeBrowser([context]);
    const placeCall = jest.fn().mockResolvedValue({ connected: false, error: 'no answer' });

    const result = await runOneCall({ browser, callId: 'call-0', placeCall, callTimeoutMs: 1000, testState: { cancelled: false } });

    expect(result.status).toBe('failed');
    expect(result.error).toBe('no answer');
  });

  it('times out a call script that never resolves, regardless of the script\'s own logic', async () => {
    const context = makeFakeContext(makeFakePage());
    const browser = makeFakeBrowser([context]);
    const placeCall = jest.fn().mockReturnValue(new Promise(() => {})); // never resolves

    const result = await runOneCall({ browser, callId: 'call-0', placeCall, callTimeoutMs: 20, testState: { cancelled: false } });

    expect(result.status).toBe('timeout');
    expect(context.close).toHaveBeenCalled();
  });

  it('closes the context even when the call script throws', async () => {
    const context = makeFakeContext(makeFakePage());
    const browser = makeFakeBrowser([context]);
    const placeCall = jest.fn().mockRejectedValue(new Error('boom'));

    const result = await runOneCall({ browser, callId: 'call-0', placeCall, callTimeoutMs: 1000, testState: { cancelled: false } });

    expect(result.status).toBe('failed');
    expect(result.error).toBe('boom');
    expect(context.close).toHaveBeenCalled();
  });

  it('reports cancelled instead of failed when the test was cancelled', async () => {
    const context = makeFakeContext(makeFakePage());
    const browser = makeFakeBrowser([context]);
    const placeCall = jest.fn().mockRejectedValue(new Error('Target closed'));

    const result = await runOneCall({ browser, callId: 'call-0', placeCall, callTimeoutMs: 1000, testState: { cancelled: true } });

    expect(result.status).toBe('cancelled');
    expect(result.error).toBeNull();
  });
});

describe('runWebRtcLoadTest', () => {
  let mainWindow;

  beforeEach(() => {
    jest.clearAllMocks();
    mainWindow = { webContents: { send: jest.fn() } };
  });

  it('launches Chromium with the fake audio device flags', async () => {
    const browser = makeFakeBrowser([makeFakeContext(makeFakePage())]);
    chromium.launch.mockResolvedValue(browser);

    await runWebRtcLoadTest(mainWindow, {
      callScript: { mode: 'inline', code: 'module.exports = async function() { return { connected: true }; };' },
      config: { targetConcurrency: 1, rampUpSeconds: 0 }
    });

    expect(chromium.launch).toHaveBeenCalledWith({
      args: [
        '--use-fake-device-for-media-stream',
        '--use-file-for-fake-audio-capture=/tmp/userData/webrtc-beep-cache/beep-abc123.wav',
        '--use-fake-ui-for-media-stream'
      ]
    });
  });

  it('clamps target concurrency to the hard cap of 50', async () => {
    const contexts = Array.from({ length: 5 }, () => makeFakeContext(makeFakePage()));
    const browser = makeFakeBrowser(contexts);
    chromium.launch.mockResolvedValue(browser);

    await runWebRtcLoadTest(mainWindow, {
      callScript: { mode: 'inline', code: 'module.exports = async function() { return { connected: true }; };' },
      config: { targetConcurrency: 999, rampUpSeconds: 0 }
    });
    await flushAsync();
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith(
      'main:webrtc-load-test-done',
      expect.objectContaining({ summary: expect.objectContaining({ total: 50 }) })
    );
  });

  it('streams a progress event per completed call and a done event with a summary', async () => {
    const contexts = [makeFakeContext(makeFakePage()), makeFakeContext(makeFakePage())];
    const browser = makeFakeBrowser(contexts);
    chromium.launch.mockResolvedValue(browser);

    await runWebRtcLoadTest(mainWindow, {
      callScript: { mode: 'inline', code: 'module.exports = async function() { return { connected: true }; };' },
      config: { targetConcurrency: 2, rampUpSeconds: 0 }
    });
    await flushAsync();
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:webrtc-call-progress', expect.objectContaining({
      result: expect.objectContaining({ status: 'connected' })
    }));
    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:webrtc-load-test-done', expect.objectContaining({
      summary: { total: 2, connected: 2, media: null }
    }));
    expect(browser.close).toHaveBeenCalled();
  });

  it('emits a "connecting" progress event before a call starts, so the UI can track concurrency over time', async () => {
    const browser = makeFakeBrowser([makeFakeContext(makeFakePage())]);
    chromium.launch.mockResolvedValue(browser);

    const { testUid } = await runWebRtcLoadTest(mainWindow, {
      callScript: { mode: 'inline', code: 'module.exports = async function() { return { connected: true }; };' },
      config: { targetConcurrency: 1, rampUpSeconds: 0 }
    });
    await flushAsync();
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:webrtc-call-progress', {
      testUid,
      result: { callId: 'call-0', status: 'connecting', connectedAtMs: null, error: null }
    });
  });
});
