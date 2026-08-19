import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { IconPlus } from '@tabler/icons';
import { summaryFromStats, mergeDurationStats, endpointSummaries, endpointLimits, checkSummaries } from '@usebruno/perf';
import Button from 'ui/Button/index';
import { checkK6Availability } from 'providers/ReduxStore/slices/perfTest';
import { uuid } from 'utils/common';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import {
  addFlow,
  balanceFlowWeights,
  setPerfTestFlowsConfig,
  runPerfTestFlows,
  cancelPerfTestFlows,
  perfTestFlowsReset,
  loadPerfTestFlowsConfig,
  savePerfTestFlowsConfig,
  clearPerfTestFlowsRuns,
  exportPerfTestFlowsRuns,
  exportPerfTestFlowsAnalysis,
  exportPerfTestFlowsRunReport,
  exportPerfTestFlowsRunJson,
  importPerfTestFlowsRuns,
  setDataFile,
  loadDataFile,
  setPerfTestFlowsThresholds,
  setHtmlReportEnabled,
  savePerfTestFlowsReport,
  pinPerfTestFlowsBaseline
} from 'providers/ReduxStore/slices/perfTestFlows';
import LiveChart from 'components/PerfCharts/LiveChart';
import FailureTimeline from 'components/PerfCharts/FailureTimeline';
import CapacityCurve from 'components/PerfCharts/CapacityCurve';
import LatencyHistogram from 'components/PerfCharts/LatencyHistogram';
import LatencyPhases from 'components/PerfCharts/LatencyPhases';
import EndpointResults from 'components/PerfCharts/EndpointResults';
import AssertionResults from 'components/PerfCharts/AssertionResults';
import DroppedIterationsNotice from 'components/PerfCharts/DroppedIterationsNotice';
import DataFilePicker from 'components/PerfCharts/DataFilePicker';
import HtmlReportExport from 'components/PerfCharts/HtmlReportExport';
import ThresholdEditor from 'components/PerfCharts/ThresholdEditor';
import LoadProfileEditor from 'components/PerfCharts/LoadProfileEditor';
import RunHistory from 'components/PerfCharts/RunHistory';
import Verdict from 'components/PerfCharts/Verdict';
import FlowResultCard from 'components/PerfCharts/FlowResultCard';
import MetricTile from 'components/PerfCharts/MetricTile';
import RunLog from 'components/PerfCharts/RunLog';
import CommandBar from './CommandBar';
import FlowCanvas from './FlowCanvas';
import FlowEditor from './FlowEditor';
import SetupEditor from './SetupEditor';
import StyledWrapper from './StyledWrapper';

const STATUS_LABEL = {
  running: { text: 'Running load test...', className: 'perf-status-running' },
  cancelling: { text: 'Stopping...', className: 'perf-status-running' },
  cancelled: { text: 'Cancelled', className: 'perf-status-muted' }
};

const DEFAULT_ITEM_STATE = {
  status: 'idle',
  flows: [],
  baseline: null,
  config: { vus: 10, durationSeconds: 30, rampUpSeconds: 5, loadModel: 'vus', targetRate: 50, stageMode: 'auto', customStages: [], thresholds: { p95Ms: 500, maxErrorRate: 0.01 }, dataFile: { path: '', mode: 'sequential' } },
  thresholdsFailed: false,
  runs: [],
  dataFileInfo: null,
  dataFileError: null,
  metricsByFlow: {},
  globalMetrics: [],
  statsByFlow: {},
  statsByEndpoint: {},
  checksByEndpoint: {},
  samplesByEndpoint: {},
  failuresByEndpoint: {},
  failureTimeline: { bySecond: {} },
  setup: { steps: [] },
  htmlReport: false,
  reportPath: null,
  failuresByFlow: {},
  logs: [],
  error: null
};

const formatRoundedValue = (value) => value.toFixed(0);

// A rate is null until traffic has spanned enough time to derive one — a single request establishes
// no rate, and printing "0/s" for it would read as a measurement instead of the absence of one.
const formatRps = (value) => (value === null ? '—' : value >= 100 ? value.toFixed(0) : value.toFixed(1));

const PerfTestFlows = ({ item, collection }) => {
  const dispatch = useDispatch();
  const itemUid = item.uid;
  const itemState = useSelector((state) => state.perfTestFlows.byItemUid[itemUid]) || DEFAULT_ITEM_STATE;
  const {
    status, flows, config, thresholdsFailed, runs, baseline, dataFileInfo, dataFileError,
    metricsByFlow, globalMetrics, statsByFlow, statsByEndpoint, checksByEndpoint, samplesByEndpoint, failuresByEndpoint,
    failuresByFlow, failureTimeline, startedAt, logs, error, setup,
    htmlReport, reportPath
  } = itemState;
  const { k6Availability } = useSelector((state) => state.perfTest);
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error
  // Kept on the component, like a flow's collapsed state: a view preference, not test data the
  // config file should carry.
  const [flowsView, setFlowsView] = useState('canvas'); // canvas | list

  useEffect(() => {
    dispatch(checkK6Availability());
  }, [dispatch]);

  useEffect(() => {
    dispatch(loadPerfTestFlowsConfig(item));
  }, [dispatch, itemUid]);

  const isActive = status === 'running' || status === 'cancelling';
  const isFinished = status === 'done' || status === 'error' || status === 'cancelled';

  const totalWeight = useMemo(() => flows.reduce((sum, flow) => sum + flow.weightPercent, 0), [flows]);

  const concurrentRequests = useMemo(
    () => globalMetrics.filter((m) => m.metric === 'vus').map((m) => m.value),
    [globalMetrics]
  );

  // k6 evaluates thresholds across the whole run, so the verdict has to be explained against a
  // run-wide summary — the same one the history record is built from — not a single flow's. The
  // merged accumulator is kept alongside it because the histogram reads the bucket counts directly.
  const runStats = useMemo(() => mergeDurationStats(Object.values(statsByFlow)), [statsByFlow]);
  const runSummary = useMemo(() => summaryFromStats(runStats), [runStats]);

  // Grouped by the same `name` tag the per-endpoint thresholds were scoped to, so a row's verdict is
  // the one k6 reached rather than a second opinion derived here.
  const endpoints = useMemo(
    () => endpointSummaries(statsByEndpoint, endpointLimits(flows)),
    [statsByEndpoint, flows]
  );
  const breachedEndpoints = useMemo(
    () => endpoints.filter((endpoint) => endpoint.breached).map((endpoint) => endpoint.endpoint),
    [endpoints]
  );

  // Every step emits the built-in 5xx check, so a run always produces check rows. Listing them when
  // nobody declared an assertion and nothing failed would be a table restating the error rate — it
  // earns its place once there is a declaration to confirm or a failure to name.
  const checks = useMemo(() => checkSummaries(checksByEndpoint), [checksByEndpoint]);
  const hasDeclaredAssertions = useMemo(
    () => flows.some((flow) => flow.steps.some((step) => step.assertions?.length)),
    [flows]
  );
  const showAssertions = hasDeclaredAssertions || checks.some((check) => check.failed > 0);
  const failedAssertions = useMemo(() => checks.filter((check) => check.failed > 0), [checks]);

  const handleConfigChange = (field) => (e) => {
    const value = Number(e.target.value);
    dispatch(setPerfTestFlowsConfig({ itemUid, config: { [field]: Number.isFinite(value) ? value : 0 } }));
  };

  // An empty request field is almost always an unresolved {{variable}}, and the environment editor is a
  // tab rather than a modal — so the sample can hand the reader straight to where the fix is made.
  const handleOpenEnvironmentSettings = () => {
    dispatch(addTab({
      uid: `${collection.uid}-environment-settings`,
      collectionUid: collection.uid,
      type: 'environment-settings'
    }));
  };

  const handleAddFlow = () => {
    dispatch(addFlow({ itemUid, uid: uuid(), name: `Flow ${flows.length + 1}` }));
  };

  const handleRun = () => {
    dispatch(perfTestFlowsReset({ itemUid }));
    dispatch(runPerfTestFlows(item, collection));
  };

  const handleCancel = () => {
    dispatch(cancelPerfTestFlows(itemUid));
  };

  const handleSaveConfig = async () => {
    setSaveState('saving');
    try {
      await dispatch(savePerfTestFlowsConfig(item, collection));
      setSaveState('saved');
    } catch (error) {
      setSaveState('error');
    }
  };

  const formatMs = useCallback((value) => formatRoundedValue(value), []);
  const formatCount = useCallback((value) => formatRoundedValue(value), []);

  if (k6Availability && !k6Availability.available) {
    return (
      <StyledWrapper className="p-4">
        <p className="k6-missing-banner" data-testid="k6-missing-banner">
          k6 is not installed on this machine. Install it from{' '}
          <a href="https://k6.io/docs/get-started/installation/" target="_blank" rel="noreferrer">
            k6.io/docs/get-started/installation
          </a>{' '}
          to run performance tests.
        </p>
      </StyledWrapper>
    );
  }

  const statusInfo = STATUS_LABEL[status];

  const hasResults = isActive || isFinished;

  return (
    <StyledWrapper className="flex flex-col">
      <CommandBar
        config={config}
        isActive={isActive}
        isCancelling={status === 'cancelling'}
        statusText={statusInfo?.text}
        saveState={saveState}
        onConfigChange={handleConfigChange}
        onRun={handleRun}
        onCancel={handleCancel}
        onSave={handleSaveConfig}
      />

      <div className="flex flex-col gap-5 p-4">
        {status === 'done' && (
          <Verdict
            thresholdsFailed={thresholdsFailed}
            summary={runSummary}
            thresholds={config.thresholds}
            breachedEndpoints={breachedEndpoints}
            failedAssertions={failedAssertions}
          />
        )}
        {status === 'error' && error && (
          <p className="perf-status-error" data-testid="perf-flows-error">{error}</p>
        )}

        {/* Results lead once a run exists: after the first run this is what the panel is reopened
            for, and burying it under the setup blocks means scrolling past them every time. */}
        {hasResults && (
          <section className="perf-section">
            <h3 className="perf-section-title">Results</h3>
            {/* The run's own totals. Until now every number on this panel was per-flow, so the
                question "how did the run do" had to be answered by adding five cards up. */}
            <div className="perf-run-strip">
              <MetricTile label="Requests" value={runSummary.requestCount} emphasis="lead" />
              <MetricTile
                label="Throughput"
                value={formatRps(runSummary.requestsPerSecond)}
                unit={runSummary.requestsPerSecond === null ? '' : '/s'}
                emphasis="lead"
              />
              <MetricTile
                label="p95"
                value={formatMs(runSummary.p95Ms)}
                unit="ms"
                emphasis="lead"
                state={runSummary.p95Ms > config.thresholds.p95Ms ? 'breach' : 'good'}
                hint={`≤ ${config.thresholds.p95Ms} ms`}
              />
              <MetricTile
                label="Error rate"
                value={`${(runSummary.errorRate * 100).toFixed(2)}%`}
                emphasis="lead"
                state={runSummary.errorRate > config.thresholds.maxErrorRate ? 'breach' : 'good'}
                hint={`≤ ${(config.thresholds.maxErrorRate * 100).toFixed(2)}%`}
              />
              {/* Not lead tiles: these qualify the p95 above rather than competing with it. The distance
                  between the median and the p95 is what says whether the run had a tail at all, and the
                  minimum is the floor the target can manage when it is not under pressure. */}
              <MetricTile label="p50" value={formatMs(runSummary.p50Ms)} unit="ms" />
              <MetricTile label="Min" value={formatMs(runSummary.minMs)} unit="ms" />
              <MetricTile label="Peak concurrency" value={runSummary.peakConcurrentRequests} />
            </div>
            <DroppedIterationsNotice droppedIterations={runSummary.droppedIterations} />
            {/* Placed directly under the readings it explains: the p95 tile says how slow, this
                says which part was slow. */}
            <LatencyPhases phaseMeans={runSummary.phaseMeans} />
            <LatencyHistogram stats={runStats} />
            <EndpointResults
              endpoints={endpoints}
              samplesByEndpoint={samplesByEndpoint}
              onOpenEnvironmentSettings={handleOpenEnvironmentSettings}
            />
            {showAssertions && <AssertionResults checks={checks} failuresByEndpoint={failuresByEndpoint} />}
            <LiveChart title="Concurrency over time" values={concurrentRequests} formatValue={formatCount} />
            <FailureTimeline timeline={failureTimeline} startedAt={startedAt} />
            <RunLog lines={logs} />
            <div className="flex flex-col gap-4">
              {flows.map((flow) => (
                <FlowResultCard
                  key={flow.uid}
                  name={flow.name}
                  weightPercent={flow.weightPercent}
                  metrics={metricsByFlow[flow.uid] || []}
                  stats={statsByFlow[flow.uid]}
                  failures={failuresByFlow[flow.uid]}
                  thresholds={config.thresholds}
                  isLive={isActive}
                />
              ))}
            </div>
          </section>
        )}

        <section className="perf-section">
          <div className="perf-section-head">
            <h3 className="perf-section-title">Setup</h3>
            <span className="perf-section-note">runs once, not measured</span>
          </div>
          <SetupEditor itemUid={itemUid} collection={collection} setup={setup} disabled={isActive} />
        </section>

        <section className="perf-section">
          <div className="perf-section-head">
            <h3 className="perf-section-title">Flows</h3>
            <span className={`perf-allocation${totalWeight === 100 ? ' is-complete' : ''}`}>
              {totalWeight}% of traffic allocated
            </span>
            {/* Only offered while the total is wrong: the run refuses to start until it is 100. */}
            {!isActive && flows.length > 0 && totalWeight !== 100 && (
              <button
                type="button"
                className="perf-balance-button"
                onClick={() => dispatch(balanceFlowWeights({ itemUid }))}
                data-testid="perf-flows-balance-button"
              >
                Balance to 100%
              </button>
            )}
            <div className="perf-view-toggle ml-auto" role="group" aria-label="Flows view">
              <button
                type="button"
                className={flowsView === 'canvas' ? 'is-active' : ''}
                onClick={() => setFlowsView('canvas')}
                data-testid="perf-flows-view-canvas"
              >
                Canvas
              </button>
              <button
                type="button"
                className={flowsView === 'list' ? 'is-active' : ''}
                onClick={() => setFlowsView('list')}
                data-testid="perf-flows-view-list"
              >
                List
              </button>
            </div>
          </div>
          {flowsView === 'canvas' ? (
            <FlowCanvas
              itemUid={itemUid}
              collection={collection}
              flows={flows}
              config={config}
              disabled={isActive}
              isActive={isActive}
              statsByEndpoint={statsByEndpoint}
              onAddFlow={handleAddFlow}
            />
          ) : (
            flows.map((flow) => (
              <FlowEditor key={flow.uid} itemUid={itemUid} collection={collection} flow={flow} disabled={isActive} />
            ))
          )}
          {!isActive && (
            <Button
              color="secondary"
              icon={<IconPlus size={16} />}
              onClick={handleAddFlow}
              data-testid="perf-flows-add-flow-button"
            >
              Add Flow
            </Button>
          )}
        </section>

        <section className="perf-section">
          <h3 className="perf-section-title">Configuration</h3>
          {/* Two columns rather than four stacked full-width blocks — each of these panels is a
              short form, and side by side they fit in one screen instead of four scroll steps. */}
          <div className="perf-setup-grid">
            <LoadProfileEditor
              config={config}
              disabled={isActive}
              idPrefix="perf-flows"
              onChange={(patch) => dispatch(setPerfTestFlowsConfig({ itemUid, config: patch }))}
            />
            <ThresholdEditor
              thresholds={config.thresholds}
              disabled={isActive}
              idPrefix="perf-flows"
              onChange={(thresholds) => dispatch(setPerfTestFlowsThresholds({ itemUid, thresholds }))}
            />
          </div>
          <DataFilePicker
            dataFile={config.dataFile}
            dataFileInfo={dataFileInfo}
            dataFileError={dataFileError}
            disabled={isActive}
            onPathChange={(path) => dispatch(setDataFile({ itemUid, dataFile: { path } }))}
            onModeChange={(mode) => dispatch(setDataFile({ itemUid, dataFile: { mode } }))}
            onLoad={() => dispatch(loadDataFile(itemUid, config.dataFile.path, collection.pathname))}
          />
          <HtmlReportExport
            enabled={htmlReport}
            reportPath={reportPath}
            disabled={isActive}
            idPrefix="perf-flows"
            onToggle={(enabled) => dispatch(setHtmlReportEnabled({ itemUid, enabled }))}
            onSave={() => dispatch(savePerfTestFlowsReport(item))}
          />
        </section>

        <section className="perf-section">
          <h3 className="perf-section-title">History</h3>
          <CapacityCurve runs={runs} thresholds={config.thresholds} />
          <RunHistory
            runs={runs}
            baseline={baseline}
            disabled={isActive}
            onExport={() => dispatch(exportPerfTestFlowsRuns(item))}
            onExportReport={() => dispatch(exportPerfTestFlowsAnalysis(item))}
            onExportRunReport={(run) => dispatch(exportPerfTestFlowsRunReport(item, run))}
            onExportRunJson={(run) => dispatch(exportPerfTestFlowsRunJson(item, run))}
            onImport={() => dispatch(importPerfTestFlowsRuns(item))}
            onClear={() => dispatch(clearPerfTestFlowsRuns(item))}
            onPin={(run) => dispatch(pinPerfTestFlowsBaseline(item, run))}
          />
        </section>
      </div>
    </StyledWrapper>
  );
};

export default PerfTestFlows;
