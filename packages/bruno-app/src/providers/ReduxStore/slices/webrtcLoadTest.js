import { createSlice } from '@reduxjs/toolkit';
import cloneDeep from 'lodash/cloneDeep';
import { findEnvironmentInCollection, getEnvVars } from 'utils/collections/index';
import { saveFile } from 'providers/ReduxStore/slices/collections/actions';

const MAX_CONCURRENCY = 50;

const DEFAULT_CONFIG = {
  targetConcurrency: 10,
  rampUpSeconds: 5,
  callTimeoutMs: 30000,
  audioDurationSeconds: 5
};

const DEFAULT_CALL_SCRIPT = {
  mode: 'inline', // inline | file
  code: `module.exports = async function placeCall(page, { callId, vars }) {
  await page.goto('https://your-voice-app.example.com/call?target=100');
  await page.waitForSelector('.call-status[data-state="connected"]', { timeout: 15000 });
  const connectedAtMs = Date.now();
  await page.waitForTimeout(5000);
  return { connected: true, connectedAtMs, error: null };
};
`,
  filePath: ''
};

const DEFAULT_ITEM_STATE = {
  status: 'idle', // idle | running | cancelling | cancelled | done | error
  testUid: null,
  config: DEFAULT_CONFIG,
  callScript: DEFAULT_CALL_SCRIPT,
  callResults: [],
  summary: null,
  error: null
};

const initialState = {
  byItemUid: {}
};

const getItemState = (state, itemUid) => {
  if (!state.byItemUid[itemUid]) {
    state.byItemUid[itemUid] = cloneDeep(DEFAULT_ITEM_STATE);
  }
  return state.byItemUid[itemUid];
};

const findItemStateByTestUid = (state, testUid) =>
  Object.values(state.byItemUid).find((entry) => entry.testUid === testUid);

export const webrtcLoadTestSlice = createSlice({
  name: 'webrtcLoadTest',
  initialState,
  reducers: {
    setWebRtcConfig: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.config = { ...itemState.config, ...action.payload.config };
    },
    setCallScriptMode: (state, action) => {
      getItemState(state, action.payload.itemUid).callScript.mode = action.payload.mode;
    },
    setCallScriptCode: (state, action) => {
      getItemState(state, action.payload.itemUid).callScript.code = action.payload.code;
    },
    setCallScriptFilePath: (state, action) => {
      getItemState(state, action.payload.itemUid).callScript.filePath = action.payload.filePath;
    },
    webrtcTestStarted: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.status = 'running';
      itemState.testUid = action.payload.testUid;
      itemState.callResults = [];
      itemState.summary = null;
      itemState.error = null;
    },
    webrtcTestFailedToStart: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.status = 'error';
      itemState.testUid = null;
      itemState.error = action.payload.error;
    },
    webrtcTestCancelling: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      if (itemState.status !== 'running') return;
      itemState.status = 'cancelling';
    },
    webrtcCallProgressReceived: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      itemState.callResults.push(action.payload.result);
    },
    webrtcTestFinished: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      itemState.status = action.payload.cancelled ? 'cancelled' : action.payload.error ? 'error' : 'done';
      itemState.error = action.payload.error || null;
      itemState.summary = action.payload.summary || null;
    },
    webrtcTestReset: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.status = 'idle';
      itemState.testUid = null;
      itemState.callResults = [];
      itemState.summary = null;
      itemState.error = null;
    },
    /** Hydrates config/callScript from the item's persisted file, but only the first time this
     * item is seen in this session — it must not clobber in-progress edits on every re-render. */
    webrtcConfigHydrated: (state, action) => {
      if (state.byItemUid[action.payload.itemUid]) return;
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.config = { ...DEFAULT_CONFIG, ...action.payload.config };
      itemState.callScript = { ...DEFAULT_CALL_SCRIPT, ...action.payload.callScript };
    }
  }
});

export const {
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
  webrtcConfigHydrated
} = webrtcLoadTestSlice.actions;

export const validateWebRtcLoadTest = (config, callScript) => {
  const concurrency = Number(config.targetConcurrency);
  if (!Number.isFinite(concurrency) || concurrency < 1) {
    return 'Concurrency must be at least 1.';
  }
  if (concurrency > MAX_CONCURRENCY) {
    return `Concurrency can't exceed ${MAX_CONCURRENCY} — each simulated call launches a real browser context.`;
  }
  if (callScript.mode === 'inline' && !callScript.code.trim()) {
    return 'Write a call script before running.';
  }
  if (callScript.mode === 'file' && !callScript.filePath.trim()) {
    return 'Choose a call script file before running.';
  }
  return null;
};

/** Hydrates this item's runtime state from its persisted file the first time its tab is opened
 * in this session (a no-op on subsequent calls, see webrtcConfigHydrated). */
export const loadWebRtcLoadTestConfig = (item) => (dispatch) => {
  dispatch(webrtcConfigHydrated({
    itemUid: item.uid,
    config: item.config,
    callScript: item.callScript
  }));
};

export const runWebRtcLoadTest = (item, collection) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const itemUid = item.uid;
  const { config, callScript } = getState().webrtcLoadTest.byItemUid[itemUid] || DEFAULT_ITEM_STATE;

  const validationError = validateWebRtcLoadTest(config, callScript);
  if (validationError) {
    dispatch(webrtcTestFailedToStart({ itemUid, error: validationError }));
    return;
  }

  const environment = findEnvironmentInCollection(collection, collection.activeEnvironmentUid);
  const vars = environment ? getEnvVars(environment) : {};

  // Starting a run can fail before any call is placed — a syntax error in the call script, a
  // missing script file, or Chromium failing to launch. Those reject the invoke rather than
  // arriving on the progress channel, so they have to be surfaced here or the UI silently
  // stays idle and the Run button looks dead.
  try {
    const { testUid } = await ipcRenderer.invoke('renderer:run-webrtc-load-test', {
      callScript,
      config: { ...config, vars }
    });
    dispatch(webrtcTestStarted({ itemUid, testUid }));
  } catch (error) {
    dispatch(webrtcTestFailedToStart({ itemUid, error: error.message }));
  }
};

export const importCallScriptFile = (itemUid, filePath) => async (dispatch) => {
  const { ipcRenderer } = window;
  const content = await ipcRenderer.invoke('renderer:read-webrtc-call-script-file', filePath);
  dispatch(setCallScriptCode({ itemUid, code: content }));
};

/** Persists this item's current config/callScript to its own file on disk. */
export const saveWebRtcLoadTestConfig = (item, collection) => async (dispatch, getState) => {
  const { config, callScript } = getState().webrtcLoadTest.byItemUid[item.uid] || DEFAULT_ITEM_STATE;
  const content = JSON.stringify({ config, callScript }, null, 2);
  await dispatch(saveFile(content, item.uid, collection.uid, true));
};

export const cancelWebRtcLoadTest = (itemUid) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const itemState = getState().webrtcLoadTest.byItemUid[itemUid];
  if (!itemState?.testUid) return;
  dispatch(webrtcTestCancelling({ itemUid }));
  await ipcRenderer.invoke('renderer:cancel-webrtc-load-test', itemState.testUid);
};

export default webrtcLoadTestSlice.reducer;
