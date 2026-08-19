jest.mock('./collections/actions', () => ({
  saveFile: jest.fn(() => () => Promise.resolve())
}));

import { saveFile } from './collections/actions';
import reducer, {
  setWebRtcConfig,
  setCallScriptMode,
  setCallScriptCode,
  setCallScriptFilePath,
  webrtcTestStarted,
  webrtcTestFailedToStart,
  webrtcTestCancelling,
  webrtcCallProgressReceived,
  webrtcTestFinished,
  webrtcTestReset,
  webrtcConfigHydrated,
  loadWebRtcLoadTestConfig,
  saveWebRtcLoadTestConfig,
  validateWebRtcLoadTest,
  importCallScriptFile,
  runWebRtcLoadTest
} from './webrtcLoadTest';

const ITEM_UID = 'item-1';
const inlineScript = { mode: 'inline', code: 'module.exports = async () => ({});', filePath: '' };

const buildRuntimeState = (overrides = {}) => ({
  webrtcLoadTest: {
    byItemUid: {
      [ITEM_UID]: {
        status: 'idle',
        testUid: null,
        config: { targetConcurrency: 10, rampUpSeconds: 0, callTimeoutMs: 30000, audioDurationSeconds: 5 },
        callScript: inlineScript,
        callResults: [],
        summary: null,
        error: null,
        ...overrides
      }
    }
  }
});

describe('runWebRtcLoadTest', () => {
  const item = { uid: ITEM_UID };

  it('resolves the active environment into vars and sends them to the IPC handler', async () => {
    const invoke = jest.fn().mockResolvedValue({ testUid: 'test-1' });
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();
    const getState = () => buildRuntimeState();
    const collection = {
      activeEnvironmentUid: 'env-1',
      environments: [
        {
          uid: 'env-1',
          name: 'Prod',
          variables: [{ name: 'SIP_AUTH_TOKEN', value: 'token-abc', enabled: true }]
        }
      ]
    };

    await runWebRtcLoadTest(item, collection)(dispatch, getState);

    expect(invoke).toHaveBeenCalledWith('renderer:run-webrtc-load-test', {
      callScript: inlineScript,
      config: expect.objectContaining({ vars: { SIP_AUTH_TOKEN: 'token-abc', __name__: 'Prod' } })
    });
    expect(dispatch).toHaveBeenCalledWith(webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
  });

  it('surfaces a start-up failure instead of leaving the test silently idle', async () => {
    const invoke = jest.fn().mockRejectedValue(new Error('Unexpected token }'));
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();
    const getState = () => buildRuntimeState();

    await runWebRtcLoadTest(item, {})(dispatch, getState);

    expect(dispatch).toHaveBeenCalledWith(
      webrtcTestFailedToStart({ itemUid: ITEM_UID, error: 'Unexpected token }' })
    );
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: webrtcTestStarted.type }));
  });

  it('sends empty vars when the collection has no active environment', async () => {
    const invoke = jest.fn().mockResolvedValue({ testUid: 'test-1' });
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();
    const getState = () => buildRuntimeState();
    const collection = { activeEnvironmentUid: null, environments: [] };

    await runWebRtcLoadTest(item, collection)(dispatch, getState);

    expect(invoke).toHaveBeenCalledWith('renderer:run-webrtc-load-test', {
      callScript: inlineScript,
      config: expect.objectContaining({ vars: {} })
    });
  });

  it('fails to start without touching IPC when validation fails', async () => {
    const invoke = jest.fn();
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();
    const getState = () => buildRuntimeState({ callScript: { mode: 'inline', code: '  ', filePath: '' } });
    const collection = { activeEnvironmentUid: null, environments: [] };

    await runWebRtcLoadTest(item, collection)(dispatch, getState);

    expect(invoke).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith(webrtcTestFailedToStart({ itemUid: ITEM_UID, error: expect.stringMatching(/call script/i) }));
  });
});

describe('importCallScriptFile', () => {
  it('dispatches the imported file content into the inline code field for this item', async () => {
    const invoke = jest.fn().mockResolvedValue('module.exports = async function placeCall() {};');
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();

    await importCallScriptFile(ITEM_UID, '/path/to/script.js')(dispatch);

    expect(invoke).toHaveBeenCalledWith('renderer:read-webrtc-call-script-file', '/path/to/script.js');
    expect(dispatch).toHaveBeenCalledWith(setCallScriptCode({ itemUid: ITEM_UID, code: 'module.exports = async function placeCall() {};' }));
  });

  it('propagates the error instead of dispatching when the read fails', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockRejectedValue(new Error('File not found: /bad.js')) };
    const dispatch = jest.fn();

    await expect(importCallScriptFile(ITEM_UID, '/bad.js')(dispatch)).rejects.toThrow('File not found');
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('webrtcConfigHydrated', () => {
  it('merges persisted config/callScript over the defaults on first hydrate', () => {
    const persisted = {
      itemUid: ITEM_UID,
      config: { targetConcurrency: 20 },
      callScript: { mode: 'file', filePath: '/scripts/call.js' }
    };
    const state = reducer(undefined, webrtcConfigHydrated(persisted));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.config).toEqual({ targetConcurrency: 20, rampUpSeconds: 5, callTimeoutMs: 30000, audioDurationSeconds: 5 });
    expect(itemState.callScript.mode).toBe('file');
    expect(itemState.callScript.filePath).toBe('/scripts/call.js');
  });

  it('does not clobber in-progress edits on a second hydrate for the same item', () => {
    let state = reducer(undefined, webrtcConfigHydrated({ itemUid: ITEM_UID, config: { targetConcurrency: 20 }, callScript: {} }));
    state = reducer(state, setWebRtcConfig({ itemUid: ITEM_UID, config: { targetConcurrency: 99 } }));
    state = reducer(state, webrtcConfigHydrated({ itemUid: ITEM_UID, config: { targetConcurrency: 20 }, callScript: {} }));
    expect(state.byItemUid[ITEM_UID].config.targetConcurrency).toBe(99);
  });
});

describe('loadWebRtcLoadTestConfig', () => {
  it('dispatches webrtcConfigHydrated with the item persisted fields', () => {
    const dispatch = jest.fn();
    const item = { uid: ITEM_UID, config: { targetConcurrency: 15 }, callScript: { mode: 'inline', code: 'x', filePath: '' } };

    loadWebRtcLoadTestConfig(item)(dispatch);

    expect(dispatch).toHaveBeenCalledWith(webrtcConfigHydrated({ itemUid: ITEM_UID, config: item.config, callScript: item.callScript }));
  });
});

describe('saveWebRtcLoadTestConfig', () => {
  it('serializes this item\'s current config/callScript and writes it via saveFile', async () => {
    saveFile.mockClear();
    const config = { targetConcurrency: 5, rampUpSeconds: 0, callTimeoutMs: 30000, audioDurationSeconds: 5 };
    const callScript = { mode: 'inline', code: 'module.exports = async () => ({});', filePath: '' };
    const dispatch = jest.fn();
    const getState = () => buildRuntimeState({ config, callScript });
    const item = { uid: ITEM_UID };
    const collection = { uid: 'c1' };

    await saveWebRtcLoadTestConfig(item, collection)(dispatch, getState);

    expect(saveFile).toHaveBeenCalledWith(JSON.stringify({ config, callScript }, null, 2), ITEM_UID, 'c1', true);
  });
});

describe('config reducers', () => {
  it('merges partial config updates for the given item', () => {
    const state = reducer(undefined, setWebRtcConfig({ itemUid: ITEM_UID, config: { targetConcurrency: 20 } }));
    expect(state.byItemUid[ITEM_UID].config.targetConcurrency).toBe(20);
    expect(state.byItemUid[ITEM_UID].config.rampUpSeconds).toBe(5);
  });

  it('sets the call script mode for the given item', () => {
    const state = reducer(undefined, setCallScriptMode({ itemUid: ITEM_UID, mode: 'file' }));
    expect(state.byItemUid[ITEM_UID].callScript.mode).toBe('file');
  });

  it('sets the inline call script code for the given item', () => {
    const state = reducer(undefined, setCallScriptCode({ itemUid: ITEM_UID, code: 'module.exports = async () => ({});' }));
    expect(state.byItemUid[ITEM_UID].callScript.code).toBe('module.exports = async () => ({});');
  });

  it('sets the call script file path for the given item', () => {
    const state = reducer(undefined, setCallScriptFilePath({ itemUid: ITEM_UID, filePath: '/path/to/script.js' }));
    expect(state.byItemUid[ITEM_UID].callScript.filePath).toBe('/path/to/script.js');
  });

  it('keeps separate state per item', () => {
    let state = reducer(undefined, setWebRtcConfig({ itemUid: 'item-a', config: { targetConcurrency: 1 } }));
    state = reducer(state, setWebRtcConfig({ itemUid: 'item-b', config: { targetConcurrency: 2 } }));
    expect(state.byItemUid['item-a'].config.targetConcurrency).toBe(1);
    expect(state.byItemUid['item-b'].config.targetConcurrency).toBe(2);
  });
});

describe('validateWebRtcLoadTest', () => {
  it('requires concurrency of at least 1', () => {
    expect(validateWebRtcLoadTest({ targetConcurrency: 0 }, inlineScript)).toMatch(/at least 1/);
  });

  it('rejects concurrency above the hard cap', () => {
    expect(validateWebRtcLoadTest({ targetConcurrency: 51 }, inlineScript)).toMatch(/50/);
  });

  it('requires inline code when mode is inline', () => {
    expect(validateWebRtcLoadTest({ targetConcurrency: 10 }, { mode: 'inline', code: '  ', filePath: '' })).toMatch(/call script/i);
  });

  it('requires a file path when mode is file', () => {
    expect(validateWebRtcLoadTest({ targetConcurrency: 10 }, { mode: 'file', code: '', filePath: '' })).toMatch(/file/i);
  });

  it('passes for a valid inline configuration', () => {
    expect(validateWebRtcLoadTest({ targetConcurrency: 10 }, inlineScript)).toBeNull();
  });
});

describe('run lifecycle reducers', () => {
  it('starts a test and resets call results', () => {
    let state = reducer(undefined, webrtcCallProgressReceived({ testUid: 'stale', result: { callId: 'x' } }));
    state = reducer(state, webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('running');
    expect(itemState.testUid).toBe('test-1');
    expect(itemState.callResults).toEqual([]);
  });

  it('goes straight to an error state when validation fails', () => {
    const state = reducer(undefined, webrtcTestFailedToStart({ itemUid: ITEM_UID, error: 'Write a call script before running.' }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('error');
    expect(itemState.error).toBe('Write a call script before running.');
  });

  it('appends a call result for the active test, resolved by testUid', () => {
    let state = reducer(undefined, webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    const result = { callId: 'call-0', status: 'connected' };
    state = reducer(state, webrtcCallProgressReceived({ testUid: 'test-1', result }));
    expect(state.byItemUid[ITEM_UID].callResults).toEqual([result]);
  });

  it('ignores a call result for a stale test id', () => {
    let state = reducer(undefined, webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, webrtcCallProgressReceived({ testUid: 'stale-test', result: { callId: 'call-0' } }));
    expect(state.byItemUid[ITEM_UID].callResults).toEqual([]);
  });

  it('marks the test as cancelling only while running', () => {
    let state = reducer(undefined, webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, webrtcTestCancelling({ itemUid: ITEM_UID }));
    expect(state.byItemUid[ITEM_UID].status).toBe('cancelling');
  });

  it('marks the test done with a summary when finished successfully', () => {
    let state = reducer(undefined, webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, webrtcTestFinished({ testUid: 'test-1', cancelled: false, error: null, summary: { total: 5, connected: 4 } }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('done');
    expect(itemState.summary).toEqual({ total: 5, connected: 4 });
  });

  it('marks the test cancelled, not errored, when cancelled', () => {
    let state = reducer(undefined, webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, webrtcTestCancelling({ itemUid: ITEM_UID }));
    state = reducer(state, webrtcTestFinished({ testUid: 'test-1', cancelled: true, error: null, summary: null }));
    expect(state.byItemUid[ITEM_UID].status).toBe('cancelled');
  });

  it('resets to idle state', () => {
    let state = reducer(undefined, webrtcTestStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, webrtcTestReset({ itemUid: ITEM_UID }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('idle');
    expect(itemState.testUid).toBeNull();
    expect(itemState.callResults).toEqual([]);
  });
});
