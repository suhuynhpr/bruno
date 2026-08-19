jest.mock('./collections/actions', () => ({
  saveFile: jest.fn(() => () => Promise.resolve())
}));
// nanoid ships ESM only, which jsdom's transform does not resolve here.
jest.mock('utils/common', () => ({ ...jest.requireActual('utils/common'), uuid: () => 'run-uid-1' }));

import {
  createDurationStats,
  recordMetricPoint,
  recordEndpointPoint,
  createFailureAccumulator,
  recordFailurePoint,
  createFailureTimeline,
  recordFailureTimelinePoint
} from '@usebruno/perf';
import { saveFile } from './collections/actions';
import reducer, {
  addFlow,
  removeFlow,
  renameFlow,
  setFlowWeight,
  addStep,
  removeStep,
  reorderSteps,
  duplicateFlow,
  balanceFlowWeights,
  addExtractVar,
  removeExtractVar,
  perfTestFlowsStarted,
  perfTestFlowsFailedToStart,
  perfTestFlowsCancelling,
  perfTestFlowMetricsReceived,
  perfTestFlowsFailureReceived,
  perfTestFlowsGlobalMetricsReceived,
  perfTestFlowsFinished,
  perfTestFlowsReset,
  perfTestFlowsConfigHydrated,
  setPerfTestFlowsThresholds,
  setDataFile,
  dataFileLoaded,
  dataFileFailed,
  loadPerfTestFlowsConfig,
  savePerfTestFlowsConfig,
  clearPerfTestFlowsRuns,
  runPerfTestFlows,
  cancelPerfTestFlows,
  validatePerfTestFlows,
  perfTestFlowsRunFinished,
  perfTestFlowsLogReceived,
  addStepAssertion,
  removeStepAssertion,
  setHtmlReportEnabled,
  perfTestFlowsBaselineLoaded,
  pinPerfTestFlowsBaseline
} from './perfTestFlows';

const ITEM_UID = 'item-1';

const withOneFlow = (extra = {}) => {
  let state = reducer(undefined, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'Browse' }));
  state = reducer(state, setFlowWeight({ itemUid: ITEM_UID, flowUid: 'flow-1', weightPercent: 100 }));
  if (extra.step) {
    state = reducer(state, addStep({
      itemUid: ITEM_UID,
      flowUid: 'flow-1',
      uid: 'step-1',
      stepItemUid: 'request-1',
      itemName: 'Get Users',
      itemType: 'http-request'
    }));
  }
  return state;
};

const flowsOf = (state) => state.byItemUid[ITEM_UID].flows;

describe('flow CRUD reducers', () => {
  it('adds a flow with zero weight and no steps', () => {
    const state = reducer(undefined, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'Browse' }));
    expect(flowsOf(state)).toEqual([{ uid: 'flow-1', name: 'Browse', weightPercent: 0, steps: [] }]);
  });

  it('removes a flow and its metric bucket', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowMetricsReceived({ testUid: 'test-1', flowUid: 'flow-1', points: [{ metric: 'http_reqs', value: 1 }] }));
    state = reducer(state, removeFlow({ itemUid: ITEM_UID, flowUid: 'flow-1' }));
    expect(flowsOf(state)).toEqual([]);
    expect(state.byItemUid[ITEM_UID].metricsByFlow['flow-1']).toBeUndefined();
  });

  it('renames a flow', () => {
    let state = withOneFlow();
    state = reducer(state, renameFlow({ itemUid: ITEM_UID, flowUid: 'flow-1', name: 'Checkout' }));
    expect(flowsOf(state)[0].name).toBe('Checkout');
  });

  it('sets a flow weight', () => {
    let state = reducer(undefined, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'Browse' }));
    state = reducer(state, setFlowWeight({ itemUid: ITEM_UID, flowUid: 'flow-1', weightPercent: 70 }));
    expect(flowsOf(state)[0].weightPercent).toBe(70);
  });

  it('adds and removes a step', () => {
    let state = withOneFlow({ step: true });
    expect(flowsOf(state)[0].steps).toEqual([{ uid: 'step-1', itemUid: 'request-1', itemName: 'Get Users', itemType: 'http-request', extractVars: [] }]);

    state = reducer(state, removeStep({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1' }));
    expect(flowsOf(state)[0].steps).toEqual([]);
  });

  it('adds and removes an extract var on a step', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, addExtractVar({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1', name: 'authToken', path: 'token' }));
    expect(flowsOf(state)[0].steps[0].extractVars).toEqual([{ name: 'authToken', source: 'body', path: 'token' }]);

    state = reducer(state, removeExtractVar({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1', name: 'authToken' }));
    expect(flowsOf(state)[0].steps[0].extractVars).toEqual([]);
  });

  it('keeps flows separate per item', () => {
    let state = reducer(undefined, addFlow({ itemUid: 'item-a', uid: 'flow-a', name: 'A' }));
    state = reducer(state, addFlow({ itemUid: 'item-b', uid: 'flow-b', name: 'B' }));
    expect(state.byItemUid['item-a'].flows).toEqual([{ uid: 'flow-a', name: 'A', weightPercent: 0, steps: [] }]);
    expect(state.byItemUid['item-b'].flows).toEqual([{ uid: 'flow-b', name: 'B', weightPercent: 0, steps: [] }]);
  });

  it('replaces a flow\'s steps in the given order', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, addStep({
      itemUid: ITEM_UID,
      flowUid: 'flow-1',
      uid: 'step-2',
      stepItemUid: 'request-2',
      itemName: 'Create User',
      itemType: 'http-request'
    }));

    const reversed = [...flowsOf(state)[0].steps].reverse();
    state = reducer(state, reorderSteps({ itemUid: ITEM_UID, flowUid: 'flow-1', steps: reversed }));

    expect(flowsOf(state)[0].steps.map((step) => step.uid)).toEqual(['step-2', 'step-1']);
  });

  it('duplicates a flow with fresh step identities and its own name', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, addExtractVar({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1', name: 'token', path: 't' }));

    state = reducer(state, duplicateFlow({ itemUid: ITEM_UID, flowUid: 'flow-1', uid: 'flow-2', stepUids: ['step-copy-1'] }));

    const [original, copy] = flowsOf(state);
    expect(copy.uid).toBe('flow-2');
    expect(copy.name).toBe('Browse copy');
    expect(copy.weightPercent).toBe(100);
    expect(copy.steps[0].uid).toBe('step-copy-1');
    expect(copy.steps[0].extractVars).toEqual(original.steps[0].extractVars);

    // A copy must be independent: editing it may not reach back into the original.
    state = reducer(state, addExtractVar({ itemUid: ITEM_UID, flowUid: 'flow-2', stepUid: 'step-copy-1', name: 'other', path: 'o' }));
    expect(flowsOf(state)[0].steps[0].extractVars).toHaveLength(1);
    expect(flowsOf(state)[1].steps[0].extractVars).toHaveLength(2);
  });

  it('balances weights to a total of exactly 100, remainder to the first flows', () => {
    let state = reducer(undefined, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'A' }));
    state = reducer(state, addFlow({ itemUid: ITEM_UID, uid: 'flow-2', name: 'B' }));
    state = reducer(state, addFlow({ itemUid: ITEM_UID, uid: 'flow-3', name: 'C' }));

    state = reducer(state, balanceFlowWeights({ itemUid: ITEM_UID }));

    expect(flowsOf(state).map((flow) => flow.weightPercent)).toEqual([34, 33, 33]);
  });

  it('balancing an empty flow list changes nothing', () => {
    const state = reducer(undefined, balanceFlowWeights({ itemUid: ITEM_UID }));
    expect(flowsOf(state)).toEqual([]);
  });
});

describe('validatePerfTestFlows', () => {
  it('requires at least one flow', () => {
    expect(validatePerfTestFlows([])).toMatch(/at least one flow/i);
  });

  it('requires every flow to have at least one step', () => {
    const flows = [{ uid: 'a', name: 'Browse', weightPercent: 100, steps: [] }];
    expect(validatePerfTestFlows(flows)).toMatch(/at least one step/i);
  });

  it('requires weights to add up to 100', () => {
    const flows = [
      { uid: 'a', name: 'Browse', weightPercent: 70, steps: [{ uid: 's1' }] },
      { uid: 'b', name: 'Checkout', weightPercent: 20, steps: [{ uid: 's2' }] }
    ];
    expect(validatePerfTestFlows(flows)).toMatch(/90%/);
  });

  it('passes when every flow has a step and weights sum to 100', () => {
    const flows = [
      { uid: 'a', name: 'Browse', weightPercent: 70, steps: [{ uid: 's1' }] },
      { uid: 'b', name: 'Checkout', weightPercent: 30, steps: [{ uid: 's2' }] }
    ];
    expect(validatePerfTestFlows(flows, 10)).toBeNull();
  });

  it('requires at least 1 VU per flow with allocated traffic', () => {
    const flows = [
      { uid: 'a', name: 'Browse', weightPercent: 70, steps: [{ uid: 's1' }] },
      { uid: 'b', name: 'Checkout', weightPercent: 20, steps: [{ uid: 's2' }] },
      { uid: 'c', name: 'Search', weightPercent: 10, steps: [{ uid: 's3' }] }
    ];
    expect(validatePerfTestFlows(flows, 2)).toMatch(/at least the number of flows/i);
  });

  it('names the VUs field when it was emptied, rather than blaming the flow count', () => {
    const flows = [
      { uid: 'a', name: 'Browse', weightPercent: 70, steps: [{ uid: 's1' }] },
      { uid: 'b', name: 'Checkout', weightPercent: 30, steps: [{ uid: 's2' }] }
    ];

    // An emptied number input arrives as 0, not NaN.
    expect(validatePerfTestFlows(flows, 0)).toMatch(/must be at least 1/i);
    expect(validatePerfTestFlows(flows, undefined)).toMatch(/must be at least 1/i);
  });
});

describe('perfTestFlowsConfigHydrated', () => {
  it('hydrates flows and merges config over the defaults on first hydrate', () => {
    const persisted = { itemUid: ITEM_UID, flows: [{ uid: 'a', name: 'Browse', weightPercent: 100, steps: [] }], config: { vus: 25 } };
    const state = reducer(undefined, perfTestFlowsConfigHydrated(persisted));
    expect(flowsOf(state)).toEqual(persisted.flows);
    expect(state.byItemUid[ITEM_UID].config).toEqual(
      expect.objectContaining({ vus: 25, durationSeconds: 30, rampUpSeconds: 5 })
    );
  });

  it('does not clobber in-progress edits on a second hydrate for the same item', () => {
    let state = reducer(undefined, perfTestFlowsConfigHydrated({ itemUid: ITEM_UID, flows: [], config: {} }));
    state = reducer(state, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'Browse' }));
    state = reducer(state, perfTestFlowsConfigHydrated({ itemUid: ITEM_UID, flows: [], config: {} }));
    expect(flowsOf(state)).toHaveLength(1);
  });
});

describe('loadPerfTestFlowsConfig', () => {
  it('dispatches perfTestFlowsConfigHydrated with the item persisted fields', () => {
    const dispatch = jest.fn();
    const item = { uid: ITEM_UID, flows: [{ uid: 'a' }], config: { vus: 20 } };

    loadPerfTestFlowsConfig(item)(dispatch);

    expect(dispatch).toHaveBeenCalledWith(perfTestFlowsConfigHydrated({ itemUid: ITEM_UID, flows: item.flows, config: item.config }));
  });
});

describe('savePerfTestFlowsConfig', () => {
  it('serializes this item\'s current flows/config and writes it via saveFile', async () => {
    saveFile.mockClear();
    const flows = [{ uid: 'a', weightPercent: 100, steps: [] }];
    const config = { vus: 10, durationSeconds: 30, rampUpSeconds: 5 };
    const getState = () => ({ perfTestFlows: { byItemUid: { [ITEM_UID]: { flows, config } } } });
    const dispatch = jest.fn();
    const item = { uid: ITEM_UID };
    const collection = { uid: 'c1' };

    await savePerfTestFlowsConfig(item, collection)(dispatch, getState);

    expect(saveFile).toHaveBeenCalledWith(JSON.stringify({ flows, config }, null, 2), ITEM_UID, 'c1', true);
  });

  // A test that never used a setup phase must read on disk exactly as it did before the phase
  // existed, so the key is written only when it holds something.
  it('omits the setup phase from the file when it has no steps', async () => {
    saveFile.mockClear();
    const flows = [{ uid: 'a', weightPercent: 100, steps: [] }];
    const config = { vus: 10 };
    const getState = () => ({
      perfTestFlows: { byItemUid: { [ITEM_UID]: { flows, config, setup: { steps: [] } } } }
    });

    await savePerfTestFlowsConfig({ uid: ITEM_UID }, { uid: 'c1' })(jest.fn(), getState);

    expect(saveFile).toHaveBeenCalledWith(JSON.stringify({ flows, config }, null, 2), ITEM_UID, 'c1', true);
  });

  it('writes the setup phase when one is configured', async () => {
    saveFile.mockClear();
    const flows = [{ uid: 'a', weightPercent: 100, steps: [] }];
    const config = { vus: 10 };
    const setup = { steps: [{ uid: 's1', itemName: 'Login', extractVars: [{ name: 'token', source: 'body', path: 'access_token' }] }] };
    const getState = () => ({ perfTestFlows: { byItemUid: { [ITEM_UID]: { flows, config, setup } } } });

    await savePerfTestFlowsConfig({ uid: ITEM_UID }, { uid: 'c1' })(jest.fn(), getState);

    expect(saveFile).toHaveBeenCalledWith(JSON.stringify({ setup, flows, config }, null, 2), ITEM_UID, 'c1', true);
  });
});

describe('run lifecycle reducers', () => {
  it('initializes a metrics bucket per flow when the test starts', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('running');
    expect(itemState.metricsByFlow).toEqual({ 'flow-1': [] });
    expect(itemState.globalMetrics).toEqual([]);
  });

  it('goes straight to an error state when the request fails to build', () => {
    const state = reducer(undefined, perfTestFlowsFailedToStart({ itemUid: ITEM_UID, error: 'unsupported auth mode' }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('error');
    expect(itemState.error).toBe('unsupported auth mode');
  });

  it('routes a metric point to the correct flow bucket, resolved by testUid', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    const point = { metric: 'http_req_duration', value: 120 };
    state = reducer(state, perfTestFlowMetricsReceived({ testUid: 'test-1', flowUid: 'flow-1', points: [point] }));
    expect(state.byItemUid[ITEM_UID].metricsByFlow['flow-1']).toEqual([point]);
  });

  it('buckets failed requests into the timeline by second and status', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowMetricsReceived({
      testUid: 'test-1',
      flowUid: 'flow-1',
      points: [
        { metric: 'http_req_failed', value: 1, time: '2026-08-18T10:00:00Z', tags: { status: '502' } },
        { metric: 'http_req_failed', value: 0, time: '2026-08-18T10:00:00Z', tags: { status: '200' } }
      ]
    }));

    expect(Object.values(state.byItemUid[ITEM_UID].failureTimeline.bySecond)).toEqual([{ 'HTTP 502': 1 }]);

    // The next run must start from an empty timeline, or bursts from separate runs merge.
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-2' }));
    expect(state.byItemUid[ITEM_UID].failureTimeline.bySecond).toEqual({});
  });

  it('ignores a metric point for a flow that is not part of the running test', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowMetricsReceived({ testUid: 'test-1', flowUid: 'unknown-flow', points: [{ value: 1 }] }));
    expect(state.byItemUid[ITEM_UID].metricsByFlow['flow-1']).toEqual([]);
  });

  it('appends untagged metrics to the global bucket', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    const point = { metric: 'vus', value: 3 };
    state = reducer(state, perfTestFlowsGlobalMetricsReceived({ testUid: 'test-1', points: [point] }));
    expect(state.byItemUid[ITEM_UID].globalMetrics).toEqual([point]);
  });

  it('marks the test as cancelling only while it is running', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowsCancelling({ itemUid: ITEM_UID }));
    expect(state.byItemUid[ITEM_UID].status).toBe('cancelling');
  });

  it('marks the test cancelled, not errored, when the run was user-cancelled', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowsCancelling({ itemUid: ITEM_UID }));
    state = reducer(state, perfTestFlowsFinished({ testUid: 'test-1', cancelled: true, error: null }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('cancelled');
    expect(itemState.error).toBeNull();
  });

  it('marks the test errored when finished with an error message', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowsFinished({ testUid: 'test-1', cancelled: false, error: 'k6 exited with code 1' }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('error');
    expect(itemState.error).toBe('k6 exited with code 1');
  });

  it('resets to idle state', () => {
    let state = withOneFlow({ step: true });
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowsReset({ itemUid: ITEM_UID }));
    const itemState = state.byItemUid[ITEM_UID];
    expect(itemState.status).toBe('idle');
    expect(itemState.testUid).toBeNull();
    expect(itemState.metricsByFlow).toEqual({});
  });
});

describe('runPerfTestFlows / cancelPerfTestFlows', () => {
  it('fails to start without touching IPC when validation fails', async () => {
    const invoke = jest.fn();
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();
    const getState = () => ({ perfTestFlows: { byItemUid: { [ITEM_UID]: { flows: [], config: { vus: 10 } } } } });

    await runPerfTestFlows({ uid: ITEM_UID }, {})(dispatch, getState);

    expect(invoke).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith(perfTestFlowsFailedToStart({ itemUid: ITEM_UID, error: expect.stringMatching(/at least one flow/i) }));
  });

  it('does nothing when cancelling with no active test', async () => {
    const invoke = jest.fn();
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();
    const getState = () => ({ perfTestFlows: { byItemUid: {} } });

    await cancelPerfTestFlows(ITEM_UID)(dispatch, getState);

    expect(invoke).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('data file', () => {
  it('records the loaded columns and row count for the item', () => {
    const state = reducer(undefined, dataFileLoaded({ itemUid: ITEM_UID, columns: ['user', 'pw'], rowCount: 500 }));

    expect(state.byItemUid[ITEM_UID].dataFileInfo).toEqual({ columns: ['user', 'pw'], rowCount: 500 });
    expect(state.byItemUid[ITEM_UID].dataFileError).toBeNull();
  });

  it('clears a stale column list when the path changes, so a run cannot use the old shape', () => {
    let state = reducer(undefined, dataFileLoaded({ itemUid: ITEM_UID, columns: ['user'], rowCount: 3 }));
    state = reducer(state, setDataFile({ itemUid: ITEM_UID, dataFile: { path: '/other.csv' } }));

    expect(state.byItemUid[ITEM_UID].dataFileInfo).toBeNull();
    expect(state.byItemUid[ITEM_UID].config.dataFile.path).toBe('/other.csv');
  });

  it('keeps the loaded columns when only the row-selection mode changes', () => {
    let state = reducer(undefined, dataFileLoaded({ itemUid: ITEM_UID, columns: ['user'], rowCount: 3 }));
    state = reducer(state, setDataFile({ itemUid: ITEM_UID, dataFile: { mode: 'random' } }));

    expect(state.byItemUid[ITEM_UID].dataFileInfo).toEqual({ columns: ['user'], rowCount: 3 });
    expect(state.byItemUid[ITEM_UID].config.dataFile.mode).toBe('random');
  });

  it('replaces the column list with the failure so the UI cannot show stale columns', () => {
    let state = reducer(undefined, dataFileLoaded({ itemUid: ITEM_UID, columns: ['user'], rowCount: 3 }));
    state = reducer(state, dataFileFailed({ itemUid: ITEM_UID, error: 'Data file not found: /gone.csv' }));

    expect(state.byItemUid[ITEM_UID].dataFileInfo).toBeNull();
    expect(state.byItemUid[ITEM_UID].dataFileError).toMatch(/not found/);
  });
});

describe('thresholds', () => {
  const finishRun = (state, done) => {
    const started = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    return reducer(started, perfTestFlowsFinished({ testUid: 'test-1', ...done }));
  };

  it('merges partial threshold edits without dropping the other criterion', () => {
    const state = reducer(undefined, setPerfTestFlowsThresholds({ itemUid: ITEM_UID, thresholds: { p95Ms: 250 } }));

    expect(state.byItemUid[ITEM_UID].config.thresholds).toEqual({ p95Ms: 250, maxErrorRate: 0.01 });
  });

  it('marks a threshold breach as a failed verdict, not a runner error', () => {
    const state = finishRun(undefined, { cancelled: false, error: null, thresholdsFailed: true });

    expect(state.byItemUid[ITEM_UID].status).toBe('done');
    expect(state.byItemUid[ITEM_UID].thresholdsFailed).toBe(true);
    expect(state.byItemUid[ITEM_UID].error).toBeNull();
  });

  it('records a passing verdict when no threshold was breached', () => {
    const state = finishRun(undefined, { cancelled: false, error: null, thresholdsFailed: false });

    expect(state.byItemUid[ITEM_UID].status).toBe('done');
    expect(state.byItemUid[ITEM_UID].thresholdsFailed).toBe(false);
  });

  it('clears the previous run verdict when a new run starts', () => {
    const failed = finishRun(undefined, { cancelled: false, error: null, thresholdsFailed: true });
    const restarted = reducer(failed, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-2' }));

    expect(restarted.byItemUid[ITEM_UID].thresholdsFailed).toBe(false);
  });
});

describe('extract var sources', () => {
  const seedStep = () => {
    let state = reducer(undefined, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'Login' }));
    return reducer(
      state,
      addStep({
        itemUid: ITEM_UID,
        flowUid: 'flow-1',
        uid: 'step-1',
        stepItemUid: 'req-1',
        itemName: 'Login',
        itemType: 'http-request'
      })
    );
  };

  const varsOf = (state) => state.byItemUid[ITEM_UID].flows[0].steps[0].extractVars;

  it('defaults to the JSON body source when none is given', () => {
    const state = reducer(
      seedStep(),
      addExtractVar({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1', name: 'token', path: 'access_token' })
    );

    expect(varsOf(state)).toEqual([{ name: 'token', source: 'body', path: 'access_token' }]);
  });

  it('records the chosen source alongside the path', () => {
    const state = reducer(
      seedStep(),
      addExtractVar({
        itemUid: ITEM_UID,
        flowUid: 'flow-1',
        stepUid: 'step-1',
        name: 'redirectTo',
        source: 'header',
        path: 'Location'
      })
    );

    expect(varsOf(state)).toEqual([{ name: 'redirectTo', source: 'header', path: 'Location' }]);
  });
});

describe('perfTestFlowsRunFinished', () => {
  const stateWithNoMetrics = (overrides = {}) => ({
    perfTestFlows: {
      byItemUid: {
        [ITEM_UID]: {
          testUid: 'test-1',
          pathname: '/coll/read-apis.perf-flow.json',
          startedAt: 1000,
          config: { vus: 10 },
          metricsByFlow: { 'flow-1': [] },
          globalMetrics: [],
          ...overrides
        }
      }
    }
  });

  // k6 exits 0 when every iteration threw before its first request, so the done payload carries no
  // error and the run would otherwise be recorded — and shown — as a clean pass on zero traffic.
  it('surfaces a no-traffic run as an error instead of a pass', async () => {
    window.ipcRenderer = { invoke: jest.fn(() => []) };
    const dispatch = jest.fn();

    await perfTestFlowsRunFinished({ testUid: 'test-1', thresholdsFailed: false, cancelled: false, error: null })(
      dispatch,
      () => stateWithNoMetrics()
    );

    expect(dispatch).toHaveBeenCalledWith(
      perfTestFlowsFinished(expect.objectContaining({ error: expect.stringMatching(/without sending a request/i) }))
    );
    const [, record] = window.ipcRenderer.invoke.mock.calls[0].slice(1);
    expect(record.verdict).toBe('error');
  });

  it('records per-endpoint readings and failure evidence with the run', async () => {
    window.ipcRenderer = { invoke: jest.fn(() => []) };
    const dispatch = jest.fn();

    const statsByFlow = { 'flow-1': createDurationStats() };
    recordMetricPoint(statsByFlow['flow-1'], { metric: 'http_req_duration', value: 120, time: '2026-08-18T10:00:00Z' });

    const statsByEndpoint = {};
    recordEndpointPoint(statsByEndpoint, {
      metric: 'http_req_duration',
      value: 120,
      time: '2026-08-18T10:00:00Z',
      tags: { name: 'Get Users' }
    });

    const failuresByFlow = { 'flow-1': createFailureAccumulator() };
    recordFailurePoint(failuresByFlow['flow-1'], {
      metric: 'http_req_failed',
      value: 1,
      time: '2026-08-18T10:00:01Z',
      tags: { status: '502', name: 'Get Users' }
    });

    const failureTimeline = createFailureTimeline();
    recordFailureTimelinePoint(failureTimeline, {
      metric: 'http_req_failed',
      value: 1,
      time: '2026-08-18T10:00:01Z',
      tags: { status: '502' }
    });

    await perfTestFlowsRunFinished({ testUid: 'test-1', thresholdsFailed: true, cancelled: false, error: null })(
      dispatch,
      () => stateWithNoMetrics({
        flows: [{ uid: 'flow-1', name: 'Browse', weightPercent: 100, steps: [{ uid: 's1', itemName: 'Get Users', extractVars: [] }] }],
        statsByFlow,
        statsByEndpoint,
        failuresByFlow,
        failureTimeline
      })
    );

    const [, record] = window.ipcRenderer.invoke.mock.calls[0].slice(1);
    expect(record.endpoints).toHaveLength(1);
    expect(record.endpoints[0].endpoint).toBe('Get Users');
    expect(record.failures[0].reason).toBe('HTTP 502 Bad Gateway');
    expect(Object.values(record.failureTimeline.bySecond)).toEqual([{ 'HTTP 502': 1 }]);
  });

  it('leaves a cancelled run alone — no requests is expected when the user stopped it', async () => {
    window.ipcRenderer = { invoke: jest.fn(() => []) };
    const dispatch = jest.fn();

    await perfTestFlowsRunFinished({ testUid: 'test-1', thresholdsFailed: false, cancelled: true, error: null })(
      dispatch,
      () => stateWithNoMetrics()
    );

    const [, record] = window.ipcRenderer.invoke.mock.calls[0].slice(1);
    expect(record.verdict).toBe('cancelled');
    expect(record.error).toBeNull();
  });

  it('keeps a real error rather than replacing it with the no-traffic message', async () => {
    window.ipcRenderer = { invoke: jest.fn(() => []) };
    const dispatch = jest.fn();

    await perfTestFlowsRunFinished({ testUid: 'test-1', thresholdsFailed: false, cancelled: false, error: 'k6 exited with code 1' })(
      dispatch,
      () => stateWithNoMetrics()
    );

    const [, record] = window.ipcRenderer.invoke.mock.calls[0].slice(1);
    expect(record.error).toBe('k6 exited with code 1');
  });
});

describe('perfTestFlowsLogReceived', () => {
  const started = () => {
    let state = withOneFlow({ step: true });
    return reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
  };

  it('appends k6 log lines for the running test', () => {
    let state = started();
    state = reducer(state, perfTestFlowsLogReceived({ testUid: 'test-1', line: 'level=warn msg="x"' }));
    state = reducer(state, perfTestFlowsLogReceived({ testUid: 'test-1', line: 'k6 exited with code 0' }));

    expect(state.byItemUid[ITEM_UID].logs).toEqual(['level=warn msg="x"', 'k6 exited with code 0']);
  });

  it('ignores lines from a test that is no longer the active one', () => {
    let state = started();
    state = reducer(state, perfTestFlowsLogReceived({ testUid: 'stale-test', line: 'from an old run' }));

    expect(state.byItemUid[ITEM_UID].logs).toEqual([]);
  });

  // A failing run can emit a line per iteration; the buffer has to stay bounded like the metrics one.
  it('keeps only the most recent lines once the cap is reached', () => {
    let state = started();
    for (let i = 0; i < 350; i++) {
      state = reducer(state, perfTestFlowsLogReceived({ testUid: 'test-1', line: `line ${i}` }));
    }

    const { logs } = state.byItemUid[ITEM_UID];
    expect(logs).toHaveLength(300);
    expect(logs[logs.length - 1]).toBe('line 349');
    expect(logs[0]).toBe('line 50');
  });

  it('clears the log when a new run starts', () => {
    let state = started();
    state = reducer(state, perfTestFlowsLogReceived({ testUid: 'test-1', line: 'old' }));
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-2' }));

    expect(state.byItemUid[ITEM_UID].logs).toEqual([]);
  });
});

describe('step assertions', () => {
  const stepOf = (state) => flowsOf(state)[0].steps[0];
  const addAssertion = (state, assertion) =>
    reducer(state, addStepAssertion({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1', assertion }));

  it('declares an assertion on the step it was added to', () => {
    const state = addAssertion(withOneFlow({ step: true }), { kind: 'status', expected: 200 });

    expect(stepOf(state).assertions).toEqual([{ kind: 'status', expected: 200 }]);
  });

  it('keeps declaration order, which is the order the checks are emitted in', () => {
    let state = addAssertion(withOneFlow({ step: true }), { kind: 'status', expected: 200 });
    state = addAssertion(state, { kind: 'body', path: 'data.id', operator: 'exists' });

    expect(stepOf(state).assertions.map((assertion) => assertion.kind)).toEqual(['status', 'body']);
  });

  it('removes only the assertion at the given position', () => {
    let state = addAssertion(withOneFlow({ step: true }), { kind: 'status', expected: 200 });
    state = addAssertion(state, { kind: 'duration', maxMs: 800 });
    state = reducer(state, removeStepAssertion({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1', index: 0 }));

    expect(stepOf(state).assertions).toEqual([{ kind: 'duration', maxMs: 800 }]);
  });

  // Absent rather than an empty array, so a step that had its last assertion removed is written to
  // disk exactly as a step that never had one.
  it('leaves no assertions key behind once the last one is removed', () => {
    let state = addAssertion(withOneFlow({ step: true }), { kind: 'status', expected: 200 });
    state = reducer(state, removeStepAssertion({ itemUid: ITEM_UID, flowUid: 'flow-1', stepUid: 'step-1', index: 0 }));

    expect(stepOf(state).assertions).toBeUndefined();
  });
});

describe('check metrics', () => {
  const started = () => reducer(withOneFlow({ step: true }), perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
  const receive = (state, point) =>
    reducer(state, perfTestFlowMetricsReceived({ testUid: 'test-1', flowUid: 'flow-1', points: [point] }));

  it('accumulates a check\'s outcomes run-wide, by endpoint', () => {
    let state = started();
    state = receive(state, { metric: 'checks', value: 1, tags: { check: 'status is 200', name: 'Get Users' } });
    state = receive(state, { metric: 'checks', value: 0, tags: { check: 'status is 200', name: 'Get Users' } });

    expect(state.byItemUid[ITEM_UID].checksByEndpoint).toEqual({
      'Get Users': { 'status is 200': { passed: 1, failed: 1 } }
    });
  });

  // Charting them would take a slot per assertion per request from the buffer the sparklines read.
  it('keeps check points out of the capped chart buffer', () => {
    const state = receive(started(), { metric: 'checks', value: 1, tags: { check: 'status is 200', name: 'Get Users' } });

    expect(state.byItemUid[ITEM_UID].metricsByFlow['flow-1']).toEqual([]);
  });

  it('discards the previous run\'s assertion results when a new run starts', () => {
    const withChecks = receive(started(), { metric: 'checks', value: 0, tags: { check: 'status is 200', name: 'Get Users' } });
    const restarted = reducer(withChecks, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-2' }));

    expect(restarted.byItemUid[ITEM_UID].checksByEndpoint).toEqual({});
  });
});

describe('failing responses', () => {
  const started = () => reducer(withOneFlow({ step: true }), perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
  const failure = (overrides = {}) => ({
    name: 'Get Users',
    failedChecks: ['success is \'true\''],
    method: 'POST',
    url: 'https://api.example.com/users',
    requestBody: '{"workflow_id":""}',
    status: 200,
    error: null,
    durationMs: 12,
    responseHeaders: { 'Content-Type': 'application/json' },
    responseBody: '{"success":false,"error":"workflow_id required"}',
    ...overrides
  });
  const receive = (state, payload) => reducer(state, perfTestFlowsFailureReceived({ testUid: 'test-1', failure: payload }));
  const failuresOf = (state) => state.byItemUid[ITEM_UID].failuresByEndpoint;

  // Keyed by the same `name` tag the assertion table groups by, so the row a reader clicks and the
  // payloads they get back describe the same endpoint.
  it('keeps a failing response under the endpoint that produced it', () => {
    const state = receive(started(), failure());

    expect(failuresOf(state)).toEqual({ 'Get Users': [failure()] });
  });

  it('keeps several, since an endpoint can fail two ways at once', () => {
    let state = receive(started(), failure());
    state = receive(state, failure({ status: 500, failedChecks: ['a response arrived and was not a 5xx'] }));

    expect(failuresOf(state)['Get Users']).toHaveLength(2);
    expect(failuresOf(state)['Get Users'][1].status).toBe(500);
  });

  /**
   * The script's budget is per virtual user and there is no counter shared across them, so 200 VUs each
   * reporting their first few failures still arrives as hundreds of payloads for one endpoint — each
   * carrying a request and a response body.
   */
  it('caps what one endpoint can accumulate, however many virtual users report', () => {
    let state = started();
    for (let index = 0; index < 20; index++) state = receive(state, failure({ durationMs: index }));
    const afterTwenty = failuresOf(state)['Get Users'].length;

    for (let index = 20; index < 60; index++) state = receive(state, failure({ durationMs: index }));

    // Capped rather than merely trimmed: forty more arriving changes nothing, and what is held is a
    // small fraction of what was sent.
    expect(failuresOf(state)['Get Users']).toHaveLength(afterTwenty);
    expect(afterTwenty).toBeLessThan(20);
    // The first ones are kept: they arrived while the run was still ramping, and a later one says the
    // same thing about the same broken response.
    expect(failuresOf(state)['Get Users'][0].durationMs).toBe(0);
  });

  it('ignores a failure from a run that is no longer the current one', () => {
    const state = reducer(started(), perfTestFlowsFailureReceived({ testUid: 'stale-test', failure: failure() }));

    expect(failuresOf(state)).toEqual({});
  });

  it('discards the previous run\'s failures when a new run starts', () => {
    const withFailure = receive(started(), failure());
    const restarted = reducer(withFailure, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-2' }));

    expect(failuresOf(restarted)).toEqual({});
  });
});

describe('HTML report', () => {
  const itemStateOf = (state) => state.byItemUid[ITEM_UID];

  it('is off until asked for', () => {
    expect(itemStateOf(reducer(undefined, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'Browse' }))).htmlReport)
      .toBe(false);
  });

  it('remembers the choice for the next run', () => {
    const state = reducer(undefined, setHtmlReportEnabled({ itemUid: ITEM_UID, enabled: true }));

    expect(itemStateOf(state).htmlReport).toBe(true);
  });

  // The choice is intent for the next run rather than part of what the test is, so it must not reach
  // the file — `bru perf` takes a path on the command line and could not act on a boolean anyway.
  it('is not written to the test file', async () => {
    let state = reducer(undefined, setHtmlReportEnabled({ itemUid: ITEM_UID, enabled: true }));
    state = reducer(state, addFlow({ itemUid: ITEM_UID, uid: 'flow-1', name: 'Browse' }));

    const dispatch = jest.fn((thunk) => (typeof thunk === 'function' ? thunk(dispatch, () => ({ perfTestFlows: state })) : thunk));
    await savePerfTestFlowsConfig({ uid: ITEM_UID }, { uid: 'c1' })(dispatch, () => ({ perfTestFlows: state }));

    expect(saveFile.mock.calls[0][0]).not.toContain('htmlReport');
  });

  it('holds the path k6 wrote the report to once the run finished', () => {
    const started = reducer(undefined, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    const finished = reducer(started, perfTestFlowsFinished({ testUid: 'test-1', reportPath: '/tmp/report.html' }));

    expect(itemStateOf(finished).reportPath).toBe('/tmp/report.html');
  });

  // k6 declines to write a report for a run too short to aggregate, and a path pointing at no file
  // would offer a save button that cannot produce one.
  it('holds no path when the run produced no report', () => {
    const started = reducer(undefined, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    const finished = reducer(started, perfTestFlowsFinished({ testUid: 'test-1' }));

    expect(itemStateOf(finished).reportPath).toBeNull();
  });

  it('drops the previous run\'s report when a new run starts', () => {
    let state = reducer(undefined, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1' }));
    state = reducer(state, perfTestFlowsFinished({ testUid: 'test-1', reportPath: '/tmp/report.html' }));
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-2' }));

    expect(itemStateOf(state).reportPath).toBeNull();
  });
});

describe('run context', () => {
  const CONTEXT = { environmentName: 'staging', targets: ['api.staging.example.com'], git: { commit: 'a1b2c3d', branch: 'main', dirty: false } };

  // Captured when the run starts rather than when it finishes: the environment can be switched while the
  // run is still going, and the record has to describe the run that happened.
  it('holds what the run was pointed at from the moment it starts', () => {
    const state = reducer(undefined, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1', context: CONTEXT }));

    expect(state.byItemUid[ITEM_UID].context).toEqual(CONTEXT);
  });

  it('drops the previous run\'s context when a new run starts without one', () => {
    let state = reducer(undefined, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-1', context: CONTEXT }));
    state = reducer(state, perfTestFlowsStarted({ itemUid: ITEM_UID, testUid: 'test-2' }));

    expect(state.byItemUid[ITEM_UID].context).toBeNull();
  });

  // Built as a plain state object, like the neighbouring perfTestFlowsRunFinished tests: the reducer
  // freezes its own state, and what matters here is only that the context reaches the record.
  it('records the context with the finished run', async () => {
    const state = {
      perfTestFlows: {
        byItemUid: {
          [ITEM_UID]: {
            testUid: 'test-1',
            pathname: '/coll/read-apis.perf-flow.json',
            startedAt: 1000,
            config: { vus: 10 },
            context: CONTEXT,
            statsByFlow: { 'flow-1': { ...createDurationStats(), count: 1, sumMs: 120, buckets: [1] } }
          }
        }
      }
    };

    const invoke = jest.fn().mockResolvedValue([]);
    window.ipcRenderer = { invoke };

    await perfTestFlowsRunFinished({ testUid: 'test-1', cancelled: false, error: null, thresholdsFailed: false })(
      jest.fn(),
      () => state
    );

    const [, , savedRecord] = invoke.mock.calls.find(([channel]) => channel === 'renderer:save-perf-run');
    expect(savedRecord.context).toEqual(CONTEXT);
  });
});

describe('baseline', () => {
  const RUN = { runUid: 'r1', startedAt: 1000, summary: { p95Ms: 100 } };
  const itemStateOf = (state) => state.byItemUid[ITEM_UID];

  it('holds no baseline until one is pinned', () => {
    expect(itemStateOf(reducer(undefined, perfTestFlowsBaselineLoaded({ itemUid: ITEM_UID }))).baseline).toBeNull();
  });

  it('holds the pinned run', () => {
    const state = reducer(undefined, perfTestFlowsBaselineLoaded({ itemUid: ITEM_UID, baseline: RUN }));

    expect(itemStateOf(state).baseline).toEqual(RUN);
  });

  // The record travels whole, not by uid: history is capped, so a baseline named by uid would be lost
  // once enough runs accumulated — and the drift it exists to catch takes many runs to appear.
  it('sends the whole record to the store, not a reference to it', async () => {
    const invoke = jest.fn().mockResolvedValue(RUN);
    window.ipcRenderer = { invoke };
    const dispatch = jest.fn();

    await pinPerfTestFlowsBaseline({ uid: ITEM_UID, pathname: '/c/t.perf-flow.json' }, RUN)(dispatch);

    expect(invoke).toHaveBeenCalledWith('renderer:set-perf-baseline', '/c/t.perf-flow.json', RUN);
    expect(dispatch).toHaveBeenCalledWith(perfTestFlowsBaselineLoaded({ itemUid: ITEM_UID, baseline: RUN }));
  });

  it('unpins by sending nothing', async () => {
    const invoke = jest.fn().mockResolvedValue(null);
    window.ipcRenderer = { invoke };

    await pinPerfTestFlowsBaseline({ uid: ITEM_UID, pathname: '/c/t.perf-flow.json' }, null)(jest.fn());

    expect(invoke).toHaveBeenCalledWith('renderer:set-perf-baseline', '/c/t.perf-flow.json', null);
  });

  // The store drops the baseline with the history; leaving it in the panel would keep comparing every
  // later run against a run the table no longer lists.
  it('drops the baseline when the history is cleared', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue([]) };
    const dispatch = jest.fn();

    await clearPerfTestFlowsRuns({ uid: ITEM_UID, pathname: '/c/t.perf-flow.json' })(dispatch);

    expect(dispatch).toHaveBeenCalledWith(perfTestFlowsBaselineLoaded({ itemUid: ITEM_UID, baseline: null }));
  });
});
