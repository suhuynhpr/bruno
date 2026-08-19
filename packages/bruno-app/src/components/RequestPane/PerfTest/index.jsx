import React, { useCallback, useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { IconRun, IconX } from '@tabler/icons';
import { summaryFromStats, accumulatedFailures } from '@usebruno/perf';
import Button from 'ui/Button/index';
import {
  checkK6Availability,
  runPerfTest,
  cancelPerfTest,
  setPerfTestConfig,
  perfTestReset,
  setDataFile,
  loadDataFile,
  setPerfTestThresholds,
  loadPerfTestRuns,
  clearPerfTestRuns,
  exportPerfTestRuns,
  setHtmlReportEnabled,
  savePerfTestReport,
  pinPerfTestBaseline,
  exportPerfTestAnalysis
} from 'providers/ReduxStore/slices/perfTest';
// Run-scoped exports read nothing from either slice — the run record itself is the input — so the
// flows panel and this one share the same thunks.
import { exportPerfTestFlowsRunReport, exportPerfTestFlowsRunJson } from 'providers/ReduxStore/slices/perfTestFlows';
import LiveChart from 'components/PerfCharts/LiveChart';
import LatencyHistogram from 'components/PerfCharts/LatencyHistogram';
import LatencyPhases from 'components/PerfCharts/LatencyPhases';
import DroppedIterationsNotice from 'components/PerfCharts/DroppedIterationsNotice';
import DataFilePicker from 'components/PerfCharts/DataFilePicker';
import HtmlReportExport from 'components/PerfCharts/HtmlReportExport';
import ThresholdEditor from 'components/PerfCharts/ThresholdEditor';
import LoadProfileEditor from 'components/PerfCharts/LoadProfileEditor';
import RunHistory from 'components/PerfCharts/RunHistory';
import Verdict from 'components/PerfCharts/Verdict';
import SummaryTable from 'components/PerfCharts/SummaryTable';
import FailureBreakdown from 'components/PerfCharts/FailureBreakdown';
import RunLog from 'components/PerfCharts/RunLog';
import StyledWrapper from './StyledWrapper';

const STATUS_LABEL = {
  running: { text: 'Running load test...', className: 'perf-status-running' },
  cancelling: { text: 'Stopping...', className: 'perf-status-running' },
  cancelled: { text: 'Cancelled', className: 'perf-status-muted' }
};

const formatRoundedValue = (value) => value.toFixed(0);

const PerfTest = ({ item, collection }) => {
  const dispatch = useDispatch();
  const {
    status, config, k6Availability, thresholdsFailed, runs, dataFileInfo, dataFileError, metrics, stats, failures, logs,
    error, htmlReport, reportPath, baseline
  } = useSelector((state) => state.perfTest);

  useEffect(() => {
    dispatch(checkK6Availability());
  }, [dispatch]);

  useEffect(() => {
    dispatch(loadPerfTestRuns(item));
  }, [dispatch, item.uid]);

  const latencyValues = useMemo(
    () => metrics.filter((m) => m.metric === 'http_req_duration').map((m) => m.value),
    [metrics]
  );
  const requestsPerSecond = useMemo(() => {
    const points = metrics.filter((m) => m.metric === 'http_reqs');
    return points.map((m) => m.value);
  }, [metrics]);
  // k6's `vus` metric is the count of virtual users actively iterating at that instant —
  // i.e. how many requests are in flight concurrently, since each VU holds one in-flight
  // request at a time in this script's request-then-sleep loop.
  const concurrentRequests = useMemo(
    () => metrics.filter((m) => m.metric === 'vus').map((m) => m.value),
    [metrics]
  );

  // The verdict names which threshold broke, which needs the same summary the history record uses.
  const runSummary = useMemo(() => summaryFromStats(stats), [stats]);

  const isActive = status === 'running' || status === 'cancelling';
  const isFinished = status === 'done' || status === 'error' || status === 'cancelled';

  const handleConfigChange = (field) => (e) => {
    const value = Number(e.target.value);
    dispatch(setPerfTestConfig({ [field]: Number.isFinite(value) ? value : 0 }));
  };

  const handleRun = () => {
    dispatch(perfTestReset());
    dispatch(runPerfTest(item, collection, config));
  };

  const handleCancel = () => {
    dispatch(cancelPerfTest());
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

  return (
    <StyledWrapper className="flex flex-col gap-4 p-4">
      <div className="flex gap-4 items-end">
        <div className="flex flex-col gap-1">
          <label className="perf-config-label" htmlFor="perf-vus">Concurrent Requests (VUs)</label>
          <input
            id="perf-vus"
            data-testid="perf-test-vus-input"
            type="number"
            min="1"
            className="perf-config-input"
            value={config.vus}
            disabled={isActive}
            onChange={handleConfigChange('vus')}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="perf-config-label" htmlFor="perf-duration">Duration (s)</label>
          <input
            id="perf-duration"
            data-testid="perf-test-duration-input"
            type="number"
            min="1"
            className="perf-config-input"
            value={config.durationSeconds}
            disabled={isActive}
            onChange={handleConfigChange('durationSeconds')}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="perf-config-label" htmlFor="perf-rampup">Ramp-up (s)</label>
          <input
            id="perf-rampup"
            data-testid="perf-test-rampup-input"
            type="number"
            min="0"
            className="perf-config-input"
            value={config.rampUpSeconds}
            disabled={isActive}
            onChange={handleConfigChange('rampUpSeconds')}
          />
        </div>

        {isActive ? (
          <Button
            color="danger"
            icon={<IconX size={16} />}
            onClick={handleCancel}
            disabled={status === 'cancelling'}
            data-testid="perf-test-stop-button"
          >
            Stop
          </Button>
        ) : (
          <Button color="primary" icon={<IconRun size={16} />} onClick={handleRun} data-testid="perf-test-run-button">
            Run
          </Button>
        )}
      </div>

      <LoadProfileEditor
        config={config}
        disabled={isActive}
        idPrefix="perf-test"
        onChange={(patch) => dispatch(setPerfTestConfig(patch))}
      />

      <ThresholdEditor
        thresholds={config.thresholds}
        disabled={isActive}
        idPrefix="perf-test"
        onChange={(thresholds) => dispatch(setPerfTestThresholds(thresholds))}
      />

      <DataFilePicker
        dataFile={config.dataFile}
        dataFileInfo={dataFileInfo}
        dataFileError={dataFileError}
        disabled={isActive}
        onPathChange={(path) => dispatch(setDataFile({ path }))}
        onModeChange={(mode) => dispatch(setDataFile({ mode }))}
        onLoad={() => dispatch(loadDataFile(config.dataFile.path, collection.pathname))}
      />

      <HtmlReportExport
        enabled={htmlReport}
        reportPath={reportPath}
        disabled={isActive}
        idPrefix="perf-test"
        onToggle={(enabled) => dispatch(setHtmlReportEnabled({ enabled }))}
        onSave={() => dispatch(savePerfTestReport(item))}
      />

      <RunHistory
        runs={runs}
        baseline={baseline}
        disabled={isActive}
        onExport={() => dispatch(exportPerfTestRuns(item))}
        onExportReport={() => dispatch(exportPerfTestAnalysis(item))}
        onExportRunReport={(run) => dispatch(exportPerfTestFlowsRunReport(item, run))}
        onExportRunJson={(run) => dispatch(exportPerfTestFlowsRunJson(item, run))}
        onClear={() => dispatch(clearPerfTestRuns(item))}
        onPin={(run) => dispatch(pinPerfTestBaseline(item, run))}
      />

      {statusInfo && <p className={statusInfo.className}>{statusInfo.text}</p>}
      {status === 'done' && (
        <Verdict thresholdsFailed={thresholdsFailed} summary={runSummary} thresholds={config.thresholds} />
      )}
      {status === 'error' && error && <p className="perf-status-error" data-testid="perf-test-error">{error}</p>}

      <DroppedIterationsNotice droppedIterations={runSummary.droppedIterations} />

      {(isActive || isFinished) && (
        <div className="flex gap-4">
          <LiveChart title="Response Time" values={latencyValues} formatValue={formatMs} unit=" ms" />
          <LiveChart title="Requests" values={requestsPerSecond} formatValue={formatCount} />
          <LiveChart title="Concurrent Requests" values={concurrentRequests} formatValue={formatCount} />
        </div>
      )}

      {(isActive || isFinished) && <LatencyPhases phaseMeans={runSummary.phaseMeans} />}

      {(isActive || isFinished) && <LatencyHistogram stats={stats} />}

      {isFinished && <SummaryTable summary={runSummary} error={error} />}
      {isFinished && <FailureBreakdown failures={accumulatedFailures(failures)} />}
      {(isActive || isFinished) && <RunLog lines={logs} />}
    </StyledWrapper>
  );
};

export default PerfTest;
