import { createSlice } from '@reduxjs/toolkit';
import cloneDeep from 'lodash/cloneDeep';
import { buildK6FlowRequest, buildK6SetupRequest, setupVarNamesOf } from 'utils/perfTest/buildK6FlowRequest';
import { readRunContext } from 'utils/perfTest/runContext';
import { saveFile } from 'providers/ReduxStore/slices/collections/actions';
import {
  buildRunRecord,
  NO_REQUESTS_ERROR,
  createDurationStats,
  recordMetricPoint,
  summaryFromStats,
  mergeDurationStats,
  createFailureAccumulator,
  recordFailurePoint,
  accumulatedFailures,
  mergeFailureAccumulators,
  createFailureTimeline,
  recordFailureTimelinePoint,
  endpointSummaries,
  endpointLimits,
  buildAnalysisReportHtml,
  CHARTED_METRICS,
  recordEndpointPoint,
  createCheckStats,
  recordCheckPoint
} from '@usebruno/perf';
import { uuid } from 'utils/common';

const MAX_METRIC_POINTS = 500;
// k6's own diagnostics, kept for reading rather than aggregating — enough to cover a run's warnings
// and its exit line without holding a whole test's output in the store.
const MAX_LOG_LINES = 300;
/**
 * Failing responses kept per endpoint.
 *
 * Each one holds a request and a response body, so this bounds memory as well as the reading. Small on
 * purpose: a body that is wrong is usually wrong the same way every time, and the question a reader
 * brings here — "what did it actually return" — is answered by the first one. Several rather than one
 * because an endpoint can fail two ways at once, a 500 and a validation error, and a single capture
 * would present whichever arrived first as the whole story.
 */
const MAX_FAILURES_PER_ENDPOINT = 5;

const DEFAULT_CONFIG = {
  vus: 10,
  durationSeconds: 30,
  rampUpSeconds: 5,
  // How the load is shaped over time. `vus` holds concurrent users; `arrival-rate` holds a
  // request rate, which is the model that can answer capacity questions. `custom` stages make
  // spike and step profiles expressible — `auto` derives one ramp/hold/ramp plateau.
  loadModel: 'vus',
  targetRate: 50,
  stageMode: 'auto',
  customStages: [],
  // Pass/fail criteria for the run. k6 evaluates these itself and exits 99 when either is
  // breached, which becomes the run's verdict.
  thresholds: { p95Ms: 500, maxErrorRate: 0.01 },
  // A row pool every VU draws from, so concurrent users send different data instead of replaying
  // one identical request. `mode` selects how a VU picks its row — see k6-segments' ROW_PICKERS.
  dataFile: { path: '', mode: 'sequential' }
};

const DEFAULT_ITEM_STATE = {
  status: 'idle', // idle | running | cancelling | cancelled | done | error
  testUid: null,
  flows: [], // { uid, name, weightPercent, steps: [{ uid, itemUid, itemName, extractVars: [{name, path}] }] }
  // Requests run once before any virtual user starts, whose captured values every flow can use. This
  // is how a token is obtained *by* the run instead of frozen into the script when it was generated.
  setup: { steps: [] },
  // Whether k6 should also export its dashboard as a shareable HTML file. Deliberately not part of
  // `config`, which is persisted: this is the intent for the next run rather than part of what the test
  // is, and `bru perf` takes a path on the command line instead of a flag it could read from the file.
  htmlReport: false,
  // Where k6 wrote that report, once a finished run produced one. Held rather than derived because the
  // file is written by the run and cannot be reconstructed from the metrics afterwards.
  reportPath: null,
  // What the current run was pointed at — environment, hosts, commit. Captured when the run starts
  // rather than when it finishes, because the environment can be switched while it is still going.
  context: null,
  config: DEFAULT_CONFIG,
  thresholdsFailed: false,
  startedAt: null,
  pathname: null, // the item's own file path — the stable key run history is stored under
  runs: [], // finished-run history, newest first; loaded from disk, not derived from live metrics
  // The run every later run is measured against, once one has been pinned. Held whole rather than as a
  // reference into `runs`: history is capped, so a baseline named by uid would eventually be dropped —
  // and a baseline that expires is no use for the drift it exists to catch.
  baseline: null,
  // Shape of the loaded data file, for the UI to list usable {{columns}}. Derived from the file on
  // disk rather than persisted, so it can't go stale against the file the run actually reads.
  dataFileInfo: null, // { columns, rowCount } | null
  dataFileError: null,
  metricsByFlow: {},
  // Keyed by k6's `name` tag, run-wide rather than per flow: an endpoint is the same endpoint
  // whichever flow reached it, and that is the granularity its own threshold is enforced at.
  statsByEndpoint: {},
  // Each assertion's pass/fail counts, by endpoint and check name. Run-wide for the same reason.
  checksByEndpoint: {},
  // One recorded request/response per endpoint, emitted by the script on its first iteration. This is the
  // only place a payload exists at all: k6's metric stream carries none, so the readings alone cannot say
  // whether an endpoint returned real work or an error the run counted as a success.
  samplesByEndpoint: {},
  failuresByEndpoint: {},
  globalMetrics: [],
  // The buffers above are capped so the charts stay cheap; these accumulate every point, so the
  // reported counts, percentiles and failures describe the whole run rather than its tail.
  statsByFlow: {},
  failuresByFlow: {},
  // Failure counts per second per reason — bounded like the accumulators, but keeping the "when"
  // that they deliberately drop, since gateway errors under load arrive in bursts.
  failureTimeline: { bySecond: {} },
  logs: [],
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

const capMetrics = (metrics) => {
  if (metrics.length > MAX_METRIC_POINTS) {
    metrics.splice(0, metrics.length - MAX_METRIC_POINTS);
  }
};

export const perfTestFlowsSlice = createSlice({
  name: 'perfTestFlows',
  initialState,
  reducers: {
    addFlow: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.flows.push({ uid: action.payload.uid, name: action.payload.name, weightPercent: 0, steps: [] });
    },
    removeFlow: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.flows = itemState.flows.filter((flow) => flow.uid !== action.payload.flowUid);
      delete itemState.metricsByFlow[action.payload.flowUid];
    },
    renameFlow: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      if (flow) flow.name = action.payload.name;
    },
    setFlowWeight: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      if (flow) flow.weightPercent = action.payload.weightPercent;
    },
    addStep: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      if (flow) {
        flow.steps.push({
          uid: action.payload.uid,
          itemUid: action.payload.stepItemUid,
          itemName: action.payload.itemName,
          // The uid is regenerated every time a collection loads, so it means nothing once the
          // flow is on disk. The pathname is what lets `bru perf` resolve the same request in CI.
          itemPathname: action.payload.itemPathname,
          itemType: action.payload.itemType,
          extractVars: []
        });
      }
    },
    removeStep: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      if (flow) flow.steps = flow.steps.filter((step) => step.uid !== action.payload.stepUid);
    },
    reorderSteps: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      if (flow) flow.steps = action.payload.steps;
    },
    duplicateFlow: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const source = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      if (!source) return;
      // Step uids come from the caller: a reducer must stay deterministic, and every step needs a
      // fresh identity or the copy's per-step edits would land on the original's steps too.
      const stepUids = action.payload.stepUids || [];
      itemState.flows.push({
        ...cloneDeep(source),
        uid: action.payload.uid,
        name: `${source.name} copy`,
        steps: source.steps.map((step, index) => ({ ...cloneDeep(step), uid: stepUids[index] || step.uid }))
      });
    },
    balanceFlowWeights: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const count = itemState.flows.length;
      if (!count) return;
      // An even split never divides cleanly for most counts, and the run refuses to start unless
      // the total is exactly 100 — the leftover percent goes to the first flows, one point each.
      const base = Math.floor(100 / count);
      const remainder = 100 - base * count;
      itemState.flows.forEach((flow, index) => {
        flow.weightPercent = base + (index < remainder ? 1 : 0);
      });
    },
    addSetupStep: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.setup.steps.push({
        uid: action.payload.uid,
        itemUid: action.payload.stepItemUid,
        itemName: action.payload.itemName,
        itemPathname: action.payload.itemPathname,
        itemType: action.payload.itemType,
        extractVars: []
      });
    },
    removeSetupStep: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.setup.steps = itemState.setup.steps.filter((step) => step.uid !== action.payload.stepUid);
    },
    addSetupExtractVar: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const step = itemState.setup.steps.find((s) => s.uid === action.payload.stepUid);
      if (step) {
        step.extractVars.push({
          name: action.payload.name,
          source: action.payload.source || 'body',
          path: action.payload.path
        });
      }
    },
    removeSetupExtractVar: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const step = itemState.setup.steps.find((s) => s.uid === action.payload.stepUid);
      if (step) step.extractVars = step.extractVars.filter((v) => v.name !== action.payload.name);
    },
    addExtractVar: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      const step = flow?.steps.find((s) => s.uid === action.payload.stepUid);
      if (step) {
        step.extractVars.push({
          name: action.payload.name,
          source: action.payload.source || 'body',
          path: action.payload.path
        });
      }
    },
    removeExtractVar: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      const step = flow?.steps.find((s) => s.uid === action.payload.stepUid);
      if (step) step.extractVars = step.extractVars.filter((v) => v.name !== action.payload.name);
    },
    addStepAssertion: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      const step = flow?.steps.find((s) => s.uid === action.payload.stepUid);
      if (!step) return;
      // Absent rather than empty when a step has none, so a flow that declares no assertion reads on
      // disk exactly as it did before they existed.
      step.assertions = [...(step.assertions || []), action.payload.assertion];
    },
    removeStepAssertion: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      const step = flow?.steps.find((s) => s.uid === action.payload.stepUid);
      if (!step) return;
      const remaining = (step.assertions || []).filter((_, index) => index !== action.payload.index);
      step.assertions = remaining.length ? remaining : undefined;
    },
    setStepThreshold: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      const flow = itemState.flows.find((f) => f.uid === action.payload.flowUid);
      const step = flow?.steps.find((s) => s.uid === action.payload.stepUid);
      if (!step) return;

      const next = { ...step.thresholds, ...action.payload.thresholds };
      // An emptied field clears that limit rather than storing a falsy one, so a step with neither
      // limit left carries no `thresholds` key at all and the file reads as it did before any was set.
      for (const [key, value] of Object.entries(next)) {
        if (!Number.isFinite(value) || value < 0) delete next[key];
      }
      step.thresholds = Object.keys(next).length ? next : undefined;
    },
    setHtmlReportEnabled: (state, action) => {
      getItemState(state, action.payload.itemUid).htmlReport = action.payload.enabled;
    },
    setPerfTestFlowsConfig: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.config = { ...itemState.config, ...action.payload.config };
    },
    setPerfTestFlowsThresholds: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.config.thresholds = { ...itemState.config.thresholds, ...action.payload.thresholds };
    },
    setDataFile: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.config.dataFile = { ...itemState.config.dataFile, ...action.payload.dataFile };
      if (action.payload.dataFile.path !== undefined) {
        itemState.dataFileInfo = null;
        itemState.dataFileError = null;
      }
    },
    dataFileLoaded: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.dataFileInfo = { columns: action.payload.columns, rowCount: action.payload.rowCount };
      itemState.dataFileError = null;
    },
    dataFileFailed: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.dataFileInfo = null;
      itemState.dataFileError = action.payload.error;
    },
    perfTestFlowsRunsLoaded: (state, action) => {
      getItemState(state, action.payload.itemUid).runs = action.payload.runs;
    },
    perfTestFlowsBaselineLoaded: (state, action) => {
      getItemState(state, action.payload.itemUid).baseline = action.payload.baseline || null;
    },
    perfTestFlowsStarted: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.status = 'running';
      itemState.testUid = action.payload.testUid;
      itemState.metricsByFlow = itemState.flows.reduce((acc, flow) => ({ ...acc, [flow.uid]: [] }), {});
      itemState.globalMetrics = [];
      itemState.statsByFlow = {};
      itemState.statsByEndpoint = {};
      itemState.checksByEndpoint = createCheckStats();
      itemState.samplesByEndpoint = {};
      itemState.failuresByEndpoint = {};
      itemState.failuresByFlow = {};
      itemState.failureTimeline = createFailureTimeline();
      itemState.logs = [];
      itemState.error = null;
      itemState.thresholdsFailed = false;
      itemState.reportPath = null;
      itemState.context = action.payload.context || null;
      itemState.startedAt = action.payload.startedAt;
    },
    perfTestFlowsFailedToStart: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.status = 'error';
      itemState.testUid = null;
      itemState.error = action.payload.error;
    },
    perfTestFlowsCancelling: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      if (itemState.status !== 'running') return;
      itemState.status = 'cancelling';
    },
    // A batch per dispatch, not a point: the main process flushes the k6 stream every 200ms, so a
    // 100-VU run costs the store 5 updates a second instead of thousands — each dispatch re-runs
    // every mounted selector, which is what froze the UI under load.
    perfTestFlowMetricsReceived: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      const { flowUid, points } = action.payload;
      const bucket = itemState.metricsByFlow[flowUid];
      if (!bucket) return;

      if (!itemState.statsByFlow[flowUid]) itemState.statsByFlow[flowUid] = createDurationStats();
      if (!itemState.failuresByFlow[flowUid]) itemState.failuresByFlow[flowUid] = createFailureAccumulator();
      if (!itemState.failureTimeline) itemState.failureTimeline = createFailureTimeline();
      for (const point of points) {
        recordMetricPoint(itemState.statsByFlow[flowUid], point);
        recordFailurePoint(itemState.failuresByFlow[flowUid], point);
        recordFailureTimelinePoint(itemState.failureTimeline, point);
        recordEndpointPoint(itemState.statsByEndpoint, point);
        recordCheckPoint(itemState.checksByEndpoint, point);

        // Only charted metrics enter the capped buffer; the phase metrics are six points per request
        // and would evict the durations the sparklines are drawn from.
        if (CHARTED_METRICS.has(point.metric)) bucket.push(point);
      }
      capMetrics(bucket);
    },
    perfTestFlowsSampleReceived: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      const { sample } = action.payload;
      // Keyed by the same `name` tag every per-endpoint reading is grouped by, so the row a reader clicks
      // and the sample they get back describe the same endpoint.
      itemState.samplesByEndpoint[sample.name] = sample;
    },
    /**
     * The responses that failed an assertion, kept per endpoint.
     *
     * Capped here as well as in the script: the script's budget is per virtual user and there is no
     * shared counter across them, so 200 VUs each reporting their first few failures still arrives as
     * hundreds of payloads for one endpoint. A reader diagnosing a body only needs to see a handful,
     * and the first ones are the ones that arrived while the run was still ramping.
     */
    perfTestFlowsFailureReceived: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      const { failure } = action.payload;
      // Keyed by the same `name` tag the assertion table groups by, so the row a reader clicks and the
      // failures they get back describe the same endpoint.
      const bucket = itemState.failuresByEndpoint[failure.name] || (itemState.failuresByEndpoint[failure.name] = []);
      if (bucket.length >= MAX_FAILURES_PER_ENDPOINT) return;
      bucket.push(failure);
    },
    perfTestFlowsLogReceived: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      itemState.logs.push(action.payload.line);
      if (itemState.logs.length > MAX_LOG_LINES) {
        itemState.logs.splice(0, itemState.logs.length - MAX_LOG_LINES);
      }
    },
    perfTestFlowsGlobalMetricsReceived: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      if (!itemState.statsByFlow.__global) itemState.statsByFlow.__global = createDurationStats();
      for (const point of action.payload.points) {
        recordMetricPoint(itemState.statsByFlow.__global, point);
        if (CHARTED_METRICS.has(point.metric)) itemState.globalMetrics.push(point);
      }
      capMetrics(itemState.globalMetrics);
    },
    perfTestFlowsFinished: (state, action) => {
      const itemState = findItemStateByTestUid(state, action.payload.testUid);
      if (!itemState) return;
      itemState.status = action.payload.cancelled ? 'cancelled' : action.payload.error ? 'error' : 'done';
      itemState.error = action.payload.error || null;
      itemState.thresholdsFailed = Boolean(action.payload.thresholdsFailed);
      // Absent when the report was not asked for, and also when k6 declined to write one — a run too
      // short to aggregate produces no file, and offering a save button for it would be a dead end.
      itemState.reportPath = action.payload.reportPath || null;
    },
    perfTestFlowsReset: (state, action) => {
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.status = 'idle';
      itemState.testUid = null;
      itemState.metricsByFlow = {};
      itemState.globalMetrics = [];
      itemState.statsByFlow = {};
      itemState.statsByEndpoint = {};
      itemState.checksByEndpoint = createCheckStats();
      itemState.samplesByEndpoint = {};
      itemState.failuresByEndpoint = {};
      itemState.failuresByFlow = {};
      itemState.failureTimeline = createFailureTimeline();
      itemState.logs = [];
      itemState.thresholdsFailed = false;
      itemState.reportPath = null;
      itemState.context = null;
      itemState.error = null;
    },
    /** Hydrates flows/config from the item's persisted file, but only the first time this item
     * is seen in this session — it must not clobber in-progress edits on every re-render. */
    perfTestFlowsConfigHydrated: (state, action) => {
      if (state.byItemUid[action.payload.itemUid]) return;
      const itemState = getItemState(state, action.payload.itemUid);
      itemState.flows = action.payload.flows || [];
      itemState.setup = { steps: action.payload.setup?.steps || [] };
      itemState.config = { ...DEFAULT_CONFIG, ...action.payload.config };
      itemState.pathname = action.payload.pathname;
    }
  }
});

export const {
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
  addSetupStep,
  removeSetupStep,
  addSetupExtractVar,
  removeSetupExtractVar,
  setStepThreshold,
  setHtmlReportEnabled,
  addStepAssertion,
  removeStepAssertion,
  setPerfTestFlowsConfig,
  setPerfTestFlowsThresholds,
  perfTestFlowsRunsLoaded,
  perfTestFlowsBaselineLoaded,
  setDataFile,
  dataFileLoaded,
  dataFileFailed,
  perfTestFlowsStarted,
  perfTestFlowsFailedToStart,
  perfTestFlowsCancelling,
  perfTestFlowMetricsReceived,
  perfTestFlowsLogReceived,
  perfTestFlowsSampleReceived,
  perfTestFlowsFailureReceived,
  perfTestFlowsGlobalMetricsReceived,
  perfTestFlowsFinished,
  perfTestFlowsReset,
  perfTestFlowsConfigHydrated
} = perfTestFlowsSlice.actions;

/**
 * Records the finished run in history, then refreshes the list. Called instead of dispatching
 * perfTestFlowsFinished directly, because the streamed metrics are discarded on the next run —
 * this is the only point at which they can still be summarised.
 */
export const perfTestFlowsRunFinished = (payload) => async (dispatch, getState) => {
  const before = getState().perfTestFlows.byItemUid;
  const itemUid = Object.keys(before).find((uid) => before[uid].testUid === payload.testUid);
  const itemState = itemUid ? before[itemUid] : null;

  const summary = summaryFromStats(mergeDurationStats(Object.values(itemState?.statsByFlow || {})));
  const error = payload.error || (!payload.cancelled && summary.requestCount === 0 ? NO_REQUESTS_ERROR : null);

  dispatch(perfTestFlowsFinished({ ...payload, error }));
  if (!itemState || !itemState.pathname || !itemState.startedAt) return;

  const record = buildRunRecord({
    runUid: uuid(),
    startedAt: itemState.startedAt,
    finishedAt: Date.now(),
    config: itemState.config,
    context: itemState.context,
    summary,
    thresholdsFailed: payload.thresholdsFailed,
    cancelled: payload.cancelled,
    error,
    endpoints: endpointSummaries(itemState.statsByEndpoint, endpointLimits(itemState.flows)),
    failures: accumulatedFailures(mergeFailureAccumulators(Object.values(itemState.failuresByFlow || {}))),
    failureTimeline: itemState.failureTimeline || null
  });

  const { ipcRenderer } = window;
  const runs = await ipcRenderer.invoke('renderer:save-perf-run', itemState.pathname, record);
  dispatch(perfTestFlowsRunsLoaded({ itemUid, runs }));
};

export const loadPerfTestFlowsRuns = (item) => async (dispatch) => {
  const { ipcRenderer } = window;
  const [runs, baseline] = await Promise.all([
    ipcRenderer.invoke('renderer:get-perf-runs', item.pathname),
    ipcRenderer.invoke('renderer:get-perf-baseline', item.pathname)
  ]);
  dispatch(perfTestFlowsRunsLoaded({ itemUid: item.uid, runs }));
  dispatch(perfTestFlowsBaselineLoaded({ itemUid: item.uid, baseline }));
};

/**
 * Pins a run as the baseline, or unpins it when passed nothing.
 *
 * The record travels to the store whole rather than by uid, so the comparison survives the run being
 * dropped from the capped history.
 */
export const pinPerfTestFlowsBaseline = (item, run) => async (dispatch) => {
  const { ipcRenderer } = window;
  const baseline = await ipcRenderer.invoke('renderer:set-perf-baseline', item.pathname, run || null);
  dispatch(perfTestFlowsBaselineLoaded({ itemUid: item.uid, baseline }));
};

export const clearPerfTestFlowsRuns = (item) => async (dispatch) => {
  const { ipcRenderer } = window;
  const runs = await ipcRenderer.invoke('renderer:clear-perf-runs', item.pathname);
  dispatch(perfTestFlowsRunsLoaded({ itemUid: item.uid, runs }));
  // The store drops the baseline with the history; leaving it in the panel would keep comparing every
  // later run against a run the table no longer lists.
  dispatch(perfTestFlowsBaselineLoaded({ itemUid: item.uid, baseline: null }));
};

export const exportPerfTestFlowsRuns = (item) => async () => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:export-perf-runs', {
    pathname: item.pathname,
    defaultFileName: `${item.name || 'perf-test'}-runs.json`
  });
};

/**
 * Builds the analysis report from history and hands it to the main process to save. Built here
 * rather than in the main process because the runs, baseline, and thresholds already sit in this
 * slice — the report is a pure function of them.
 */
export const exportPerfTestFlowsAnalysis = (item) => async (dispatch, getState) => {
  const itemState = getState().perfTestFlows.byItemUid[item.uid];
  const runs = itemState?.runs || [];
  if (!runs.length) throw new Error('No runs to report yet — run the test at least once.');

  const html = buildAnalysisReportHtml({
    itemName: item.name || 'perf-test',
    generatedAt: Date.now(),
    runs,
    baseline: itemState.baseline,
    thresholds: itemState.config.thresholds
  });

  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:export-perf-analysis', {
    html,
    defaultFileName: `${item.name || 'perf-test'}-report.html`
  });
};

/** A filename-safe stamp of when the run started, so per-run exports sort and never collide. */
const runFileStamp = (run) => new Date(run.startedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-');

/**
 * The report for one run alone. Same document as the full report, scoped to this run and judged
 * against the limits that were in force when it ran — which is what makes it usable as evidence
 * for that specific measurement rather than for the test's whole history.
 */
export const exportPerfTestFlowsRunReport = (item, run) => async () => {
  const html = buildAnalysisReportHtml({
    itemName: `${item.name || 'perf-test'} — ${new Date(run.startedAt).toLocaleString()}`,
    generatedAt: Date.now(),
    runs: [run],
    baseline: null,
    thresholds: run.config?.thresholds || {}
  });

  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:export-perf-analysis', {
    html,
    defaultFileName: `${item.name || 'perf-test'}-run-${runFileStamp(run)}.html`
  });
};

/** Merges an exported runs file into this item's history — how history follows the collection to another machine. */
export const importPerfTestFlowsRuns = (item) => async (dispatch) => {
  const { ipcRenderer } = window;
  const { runs } = await ipcRenderer.invoke('renderer:import-perf-runs', { pathname: item.pathname });
  dispatch(perfTestFlowsRunsLoaded({ itemUid: item.uid, runs }));
};

export const exportPerfTestFlowsRunJson = (item, run) => async () => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:export-perf-run', {
    run,
    defaultFileName: `${item.name || 'perf-test'}-run-${runFileStamp(run)}.json`
  });
};

/** Reads a data file's shape so the UI can list the `{{columns}}` requests may reference. */
export const loadDataFile = (itemUid, filePath, collectionPath) => async (dispatch) => {
  const { ipcRenderer } = window;
  try {
    const { columns, rowCount } = await ipcRenderer.invoke('renderer:read-perf-data-file', filePath, collectionPath);
    dispatch(dataFileLoaded({ itemUid, columns, rowCount }));
  } catch (error) {
    dispatch(dataFileFailed({ itemUid, error: error.message }));
  }
};

/**
 * The collection a tool item belongs to, taken from the item's own path.
 *
 * The item sits at the collection root, so its directory *is* the collection — which is what a relative
 * data-file path resolves against.
 */
const collectionPathOf = (item) => (item?.pathname ? item.pathname.replace(/[\\/][^\\/]*$/, '') : null);

/** Hydrates this item's runtime state from its persisted file the first time its tab is opened
 * in this session (a no-op on subsequent calls, see perfTestFlowsConfigHydrated). */
export const loadPerfTestFlowsConfig = (item) => (dispatch) => {
  dispatch(perfTestFlowsConfigHydrated({
    itemUid: item.uid,
    flows: item.flows,
    setup: item.setup,
    config: item.config,
    pathname: item.pathname
  }));
  dispatch(loadPerfTestFlowsRuns(item));

  // Only the path is persisted, so the columns a request can reference have to be read back from
  // the file itself before the editor can offer them.
  const dataFilePath = item.config?.dataFile?.path;
  if (dataFilePath?.trim()) {
    dispatch(loadDataFile(item.uid, dataFilePath, collectionPathOf(item)));
  }
};

/** Persists this item's current flows/config to its own file on disk. */
export const savePerfTestFlowsConfig = (item, collection) => async (dispatch, getState) => {
  const { flows, config, setup } = getState().perfTestFlows.byItemUid[item.uid] || DEFAULT_ITEM_STATE;
  // `setup` is written only when it holds something, so a test that never used one reads on disk
  // exactly as it did before the phase existed.
  const content = JSON.stringify({ ...(setup?.steps?.length ? { setup } : {}), flows, config }, null, 2);
  await dispatch(saveFile(content, item.uid, collection.uid, true));
};

export const validatePerfTestFlows = (flows, vus) => {
  if (!flows.length) {
    return 'Add at least one flow before running.';
  }
  if (flows.some((flow) => !flow.steps.length)) {
    return 'Every flow needs at least one step.';
  }
  const totalWeight = flows.reduce((sum, flow) => sum + flow.weightPercent, 0);
  if (totalWeight !== 100) {
    return `Flow weights must add up to 100% (currently ${totalWeight}%).`;
  }
  // An emptied number input reaches here as 0 (`Number('') === 0`), which would otherwise fall
  // through to the flow-count check below and blame the flows for a blank field.
  if (!Number.isFinite(vus) || vus < 1) {
    return 'Total Concurrent Requests (VUs) must be at least 1.';
  }
  const activeFlowCount = flows.filter((flow) => flow.weightPercent > 0).length;
  if (activeFlowCount > vus) {
    return `Total Concurrent Requests (VUs) must be at least the number of flows with traffic allocated (${activeFlowCount}).`;
  }
  return null;
};

export const runPerfTestFlows = (item, collection) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const itemUid = item.uid;
  const itemState = getState().perfTestFlows.byItemUid[itemUid] || DEFAULT_ITEM_STATE;
  const { flows, config, setup, dataFileInfo, htmlReport } = itemState;

  const validationError = validatePerfTestFlows(flows, config.vus);
  if (validationError) {
    dispatch(perfTestFlowsFailedToStart({ itemUid, error: validationError }));
    return;
  }

  const dataColumns = dataFileInfo?.columns || [];

  // Generating the script, staging the row pool, and launching k6 all fail before any metric
  // arrives, so their errors only surface here — not on the metric or done channels.
  try {
    const setupVarNames = setupVarNamesOf(setup);
    const resolvedSetup = await buildK6SetupRequest({ setup, collection });
    const resolvedFlows = await Promise.all(
      flows.map((flow) => buildK6FlowRequest({ flow, collection, dataColumns, setupVarNames }))
    );
    const context = await readRunContext({ collection, steps: resolvedFlows.flatMap((flow) => flow.steps) });
    const { testUid } = await ipcRenderer.invoke('renderer:run-k6-flows', resolvedFlows, {
      ...config,
      // A relative data-file path resolves against the collection rather than the process's working
      // directory, which for a desktop app is wherever the launcher happened to start.
      dataFile: { ...config.dataFile, expectedColumns: dataColumns, collectionPath: collection.pathname },
      setup: resolvedSetup,
      htmlReport
    });
    dispatch(perfTestFlowsStarted({ itemUid, testUid, startedAt: Date.now(), context }));
  } catch (error) {
    dispatch(perfTestFlowsFailedToStart({ itemUid, error: error.message }));
  }
};

/**
 * Hands the run's HTML report to a file the user picks. The main process owns the copy because the
 * report is a temp file the renderer only knows the path of.
 */
export const savePerfTestFlowsReport = (item) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const reportPath = getState().perfTestFlows.byItemUid[item.uid]?.reportPath;
  if (!reportPath) return { saved: false, filePath: null };

  return ipcRenderer.invoke('renderer:save-perf-report', {
    reportPath,
    defaultFileName: `${item.name || 'perf-test'}-report.html`
  });
};

export const cancelPerfTestFlows = (itemUid) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const itemState = getState().perfTestFlows.byItemUid[itemUid];
  if (!itemState?.testUid) return;
  dispatch(perfTestFlowsCancelling({ itemUid }));
  await ipcRenderer.invoke('renderer:cancel-k6', itemState.testUid);
};

export default perfTestFlowsSlice.reducer;
