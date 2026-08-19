import { createSlice } from '@reduxjs/toolkit';
import { buildK6Request } from 'utils/perfTest/buildK6Request';
import { readRunContext } from 'utils/perfTest/runContext';
import {
  buildRunRecord,
  NO_REQUESTS_ERROR,
  createDurationStats,
  recordMetricPoint,
  summaryFromStats,
  createFailureAccumulator,
  recordFailurePoint,
  buildAnalysisReportHtml,
  CHARTED_METRICS
} from '@usebruno/perf';
import { uuid } from 'utils/common';

const MAX_METRIC_POINTS = 500;
// k6's own diagnostics, kept for reading rather than aggregating.
const MAX_LOG_LINES = 300;

const initialState = {
  status: 'idle', // idle | running | cancelling | cancelled | done | error
  testUid: null,
  k6Availability: null, // { available, path, version } | null while unchecked
  config: {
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
    // A row pool every VU draws from, so concurrent users send different data instead of
    // replaying one identical request. `mode` selects how a VU picks its row.
    dataFile: { path: '', mode: 'sequential' }
  },
  thresholdsFailed: false,
  // Whether k6 should also export its dashboard as a shareable HTML file, and where it wrote it.
  // Deliberately outside `config`, which is persisted with the request: this is the intent for the next
  // run rather than part of what the test is. The report cannot be reconstructed after the fact — k6
  // writes it while the test executes — so the path has to be held rather than derived.
  htmlReport: false,
  reportPath: null,
  // What the current run was pointed at — environment, host, commit. Captured when the run starts rather
  // than when it finishes, because the environment can be switched while it is still going.
  context: null,
  startedAt: null,
  pathname: null, // the request's own file path — the stable key run history is stored under
  runs: [], // finished-run history, newest first
  // The run every later run is measured against, once one has been pinned. Held whole rather than as a
  // reference into `runs`: history is capped, so a baseline named by uid would eventually be dropped —
  // and a baseline that expires is no use for the drift it exists to catch.
  baseline: null,
  dataFileInfo: null, // { columns, rowCount } | null
  dataFileError: null,
  metrics: [],
  // `metrics` is capped so the charts stay cheap; these accumulate every point, so the reported
  // counts, percentiles and failures describe the whole run rather than its tail.
  stats: createDurationStats(),
  failures: createFailureAccumulator(),
  logs: [],
  error: null
};

export const perfTestSlice = createSlice({
  name: 'perfTest',
  initialState,
  reducers: {
    setK6Availability: (state, action) => {
      state.k6Availability = action.payload;
    },
    setHtmlReportEnabled: (state, action) => {
      state.htmlReport = action.payload.enabled;
    },
    setPerfTestConfig: (state, action) => {
      state.config = { ...state.config, ...action.payload };
    },
    setPerfTestThresholds: (state, action) => {
      state.config.thresholds = { ...state.config.thresholds, ...action.payload };
    },
    setDataFile: (state, action) => {
      state.config.dataFile = { ...state.config.dataFile, ...action.payload };
      if (action.payload.path !== undefined) {
        state.dataFileInfo = null;
        state.dataFileError = null;
      }
    },
    dataFileLoaded: (state, action) => {
      state.dataFileInfo = { columns: action.payload.columns, rowCount: action.payload.rowCount };
      state.dataFileError = null;
    },
    dataFileFailed: (state, action) => {
      state.dataFileInfo = null;
      state.dataFileError = action.payload.error;
    },
    perfTestBaselineLoaded: (state, action) => {
      state.baseline = action.payload.baseline || null;
    },
    perfTestRunsLoaded: (state, action) => {
      state.runs = action.payload.runs;
      state.pathname = action.payload.pathname;
    },
    perfTestStarted: (state, action) => {
      state.status = 'running';
      state.testUid = action.payload.testUid;
      state.startedAt = action.payload.startedAt;
      state.metrics = [];
      state.stats = createDurationStats();
      state.failures = createFailureAccumulator();
      state.logs = [];
      state.error = null;
      state.thresholdsFailed = false;
      state.reportPath = null;
      state.context = action.payload.context || null;
    },
    perfTestFailedToStart: (state, action) => {
      state.status = 'error';
      state.testUid = null;
      state.metrics = [];
      state.stats = createDurationStats();
      state.failures = createFailureAccumulator();
      state.logs = [];
      state.error = action.payload.error;
    },
    perfTestCancelling: (state) => {
      if (state.status !== 'running') return;
      state.status = 'cancelling';
    },
    // A batch per dispatch, not a point: the main process flushes the k6 stream every 200ms, so a
    // 100-VU run costs the store 5 updates a second instead of thousands — each dispatch re-runs
    // every mounted selector, which is what froze the UI under load.
    perfTestMetricsReceived: (state, action) => {
      if (action.payload.testUid !== state.testUid) return;
      for (const point of action.payload.points) {
        recordMetricPoint(state.stats, point);
        recordFailurePoint(state.failures, point);

        // Only charted metrics enter the capped buffer; the phase metrics are six points per request
        // and would evict the durations the charts are drawn from.
        if (!CHARTED_METRICS.has(point.metric)) continue;
        state.metrics.push(point);
      }
      if (state.metrics.length > MAX_METRIC_POINTS) {
        state.metrics.splice(0, state.metrics.length - MAX_METRIC_POINTS);
      }
    },
    perfTestLogReceived: (state, action) => {
      if (action.payload.testUid !== state.testUid) return;
      state.logs.push(action.payload.line);
      if (state.logs.length > MAX_LOG_LINES) {
        state.logs.splice(0, state.logs.length - MAX_LOG_LINES);
      }
    },
    perfTestFinished: (state, action) => {
      if (action.payload.testUid !== state.testUid) return;
      state.status = action.payload.cancelled ? 'cancelled' : action.payload.error ? 'error' : 'done';
      state.error = action.payload.error || null;
      state.thresholdsFailed = Boolean(action.payload.thresholdsFailed);
      // Absent when the report was not asked for, and also when k6 declined to write one — a run too
      // short to aggregate produces no file, and offering a save button for it would be a dead end.
      state.reportPath = action.payload.reportPath || null;
    },
    perfTestReset: (state) => {
      state.status = 'idle';
      state.testUid = null;
      state.metrics = [];
      state.stats = createDurationStats();
      state.failures = createFailureAccumulator();
      state.logs = [];
      state.error = null;
      state.thresholdsFailed = false;
      state.reportPath = null;
      state.context = null;
    }
  }
});

export const {
  setK6Availability,
  setPerfTestConfig,
  setPerfTestThresholds,
  perfTestRunsLoaded,
  setDataFile,
  dataFileLoaded,
  dataFileFailed,
  perfTestStarted,
  perfTestFailedToStart,
  perfTestCancelling,
  perfTestMetricsReceived,
  perfTestLogReceived,
  perfTestFinished,
  perfTestReset,
  setHtmlReportEnabled,
  perfTestBaselineLoaded
} = perfTestSlice.actions;

export const checkK6Availability = () => async (dispatch) => {
  const { ipcRenderer } = window;
  const availability = await ipcRenderer.invoke('renderer:check-k6');
  dispatch(setK6Availability(availability));
  return availability;
};

/** Reads a data file's shape so the UI can list the `{{columns}}` the request may reference. */
export const loadDataFile = (filePath, collectionPath) => async (dispatch) => {
  const { ipcRenderer } = window;
  try {
    const { columns, rowCount } = await ipcRenderer.invoke('renderer:read-perf-data-file', filePath, collectionPath);
    dispatch(dataFileLoaded({ columns, rowCount }));
  } catch (error) {
    dispatch(dataFileFailed({ error: error.message }));
  }
};

export const runPerfTest = (item, collection, config) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const dataColumns = getState().perfTest.dataFileInfo?.columns || [];

  // Generating the script, staging the row pool, and launching k6 all fail before any metric
  // arrives, so their errors only surface here — not on the metric or done channels.
  try {
    const request = await buildK6Request({ item, collection, dataColumns });
    const context = await readRunContext({ collection, steps: [request] });
    const { testUid } = await ipcRenderer.invoke('renderer:run-k6', request, {
      ...config,
      // A relative data-file path resolves against the collection rather than the process's working
      // directory, which for a desktop app is wherever the launcher happened to start.
      dataFile: { ...config.dataFile, expectedColumns: dataColumns, collectionPath: collection.pathname },
      htmlReport: getState().perfTest.htmlReport
    });
    dispatch(perfTestStarted({ testUid, startedAt: Date.now(), context }));
  } catch (error) {
    dispatch(perfTestFailedToStart({ error: error.message }));
  }
};

/**
 * Records the finished run in history, then refreshes the list. Called instead of dispatching
 * perfTestFinished directly, because the streamed metrics are discarded on the next run — this is
 * the only point at which they can still be summarised.
 */
export const perfTestRunFinished = (payload) => async (dispatch, getState) => {
  const before = getState().perfTest;
  const summary = summaryFromStats(before.stats);
  const error = payload.error || (!payload.cancelled && summary.requestCount === 0 ? NO_REQUESTS_ERROR : null);

  dispatch(perfTestFinished({ ...payload, error }));

  const state = getState().perfTest;
  if (payload.testUid !== state.testUid || !state.pathname || !state.startedAt) return;

  const record = buildRunRecord({
    runUid: uuid(),
    startedAt: state.startedAt,
    finishedAt: Date.now(),
    config: state.config,
    context: state.context,
    summary,
    thresholdsFailed: payload.thresholdsFailed,
    cancelled: payload.cancelled,
    error
  });

  const { ipcRenderer } = window;
  const runs = await ipcRenderer.invoke('renderer:save-perf-run', state.pathname, record);
  dispatch(perfTestRunsLoaded({ runs, pathname: state.pathname }));
};

export const loadPerfTestRuns = (item) => async (dispatch) => {
  const { ipcRenderer } = window;
  const [runs, baseline] = await Promise.all([
    ipcRenderer.invoke('renderer:get-perf-runs', item.pathname),
    ipcRenderer.invoke('renderer:get-perf-baseline', item.pathname)
  ]);
  dispatch(perfTestRunsLoaded({ runs, pathname: item.pathname }));
  dispatch(perfTestBaselineLoaded({ baseline }));
};

/**
 * Pins a run as the baseline, or unpins it when passed nothing.
 *
 * The record travels to the store whole rather than by uid, so the comparison survives the run being
 * dropped from the capped history.
 */
export const pinPerfTestBaseline = (item, run) => async (dispatch) => {
  const { ipcRenderer } = window;
  const baseline = await ipcRenderer.invoke('renderer:set-perf-baseline', item.pathname, run || null);
  dispatch(perfTestBaselineLoaded({ baseline }));
};

export const clearPerfTestRuns = (item) => async (dispatch) => {
  const { ipcRenderer } = window;
  const runs = await ipcRenderer.invoke('renderer:clear-perf-runs', item.pathname);
  dispatch(perfTestRunsLoaded({ runs, pathname: item.pathname }));
  // The store drops the baseline with the history; leaving it in the panel would keep comparing every
  // later run against a run the table no longer lists.
  dispatch(perfTestBaselineLoaded({ baseline: null }));
};

export const exportPerfTestRuns = (item) => async () => {
  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:export-perf-runs', {
    pathname: item.pathname,
    defaultFileName: `${item.name || 'perf-test'}-runs.json`
  });
};

/** The flows panel's analysis report, for the single-request test — same document, this slice's history. */
export const exportPerfTestAnalysis = (item) => async (dispatch, getState) => {
  const { runs, baseline, config } = getState().perfTest;
  if (!runs.length) throw new Error('No runs to report yet — run the test at least once.');

  const html = buildAnalysisReportHtml({
    itemName: item.name || 'perf-test',
    generatedAt: Date.now(),
    runs,
    baseline,
    thresholds: config.thresholds
  });

  const { ipcRenderer } = window;
  return ipcRenderer.invoke('renderer:export-perf-analysis', {
    html,
    defaultFileName: `${item.name || 'perf-test'}-report.html`
  });
};

/**
 * Hands the run's HTML report to a file the user picks. The main process owns the copy because the
 * report is a temp file the renderer only knows the path of.
 */
export const savePerfTestReport = (item) => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const { reportPath } = getState().perfTest;
  if (!reportPath) return { saved: false, filePath: null };

  return ipcRenderer.invoke('renderer:save-perf-report', {
    reportPath,
    defaultFileName: `${item.name || 'perf-test'}-report.html`
  });
};

export const cancelPerfTest = () => async (dispatch, getState) => {
  const { ipcRenderer } = window;
  const { testUid } = getState().perfTest;
  if (!testUid) return;
  dispatch(perfTestCancelling());
  await ipcRenderer.invoke('renderer:cancel-k6', testUid);
};

export default perfTestSlice.reducer;
