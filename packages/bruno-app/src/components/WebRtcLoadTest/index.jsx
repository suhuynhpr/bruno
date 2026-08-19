import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { IconRun, IconX, IconDeviceFloppy } from '@tabler/icons';
import Button from 'ui/Button/index';
import {
  setWebRtcConfig,
  runWebRtcLoadTest,
  cancelWebRtcLoadTest,
  webrtcTestReset,
  loadWebRtcLoadTestConfig,
  saveWebRtcLoadTestConfig
} from 'providers/ReduxStore/slices/webrtcLoadTest';
import { computeWebRtcSummary, computeConcurrentCallsSeries } from 'utils/webrtc/summary';
import LiveChart from 'components/PerfCharts/LiveChart';
import CallScriptEditor from './CallScriptEditor';
import StyledWrapper from './StyledWrapper';

const STATUS_LABEL = {
  running: { text: 'Running load test...', className: 'perf-status-running' },
  cancelling: { text: 'Stopping...', className: 'perf-status-running' },
  cancelled: { text: 'Cancelled', className: 'perf-status-muted' }
};

const DEFAULT_ITEM_STATE = {
  status: 'idle',
  config: { targetConcurrency: 10, rampUpSeconds: 5, callTimeoutMs: 30000, audioDurationSeconds: 5 },
  callScript: { mode: 'inline', code: '', filePath: '' },
  callResults: [],
  summary: null,
  error: null
};

const formatRoundedValue = (value) => value.toFixed(0);
const formatPercent = (value) => `${(value * 100).toFixed(0)}%`;
// A media metric the browser never reported reads as "not measured", not as a perfect zero.
const formatMetric = (value, format) => (Number.isFinite(value) ? format(value) : '—');

const WebRtcLoadTest = ({ item, collection }) => {
  const dispatch = useDispatch();
  const itemUid = item.uid;
  const itemState = useSelector((state) => state.webrtcLoadTest.byItemUid[itemUid]) || DEFAULT_ITEM_STATE;
  const { status, config, callScript, callResults, summary: runSummary, error } = itemState;
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error

  useEffect(() => {
    dispatch(loadWebRtcLoadTestConfig(item));
  }, [dispatch, itemUid]);

  const isActive = status === 'running' || status === 'cancelling';
  const isFinished = status === 'done' || status === 'error' || status === 'cancelled';

  const concurrentCallsSeries = useMemo(() => computeConcurrentCallsSeries(callResults), [callResults]);
  const summary = useMemo(() => computeWebRtcSummary(callResults), [callResults]);
  // Media quality is aggregated in the main process, where the raw RTCStats reports are read.
  const media = runSummary?.media;

  const handleConfigChange = (field) => (e) => {
    const value = Number(e.target.value);
    dispatch(setWebRtcConfig({ itemUid, config: { [field]: Number.isFinite(value) ? value : 0 } }));
  };

  const handleRun = () => {
    dispatch(webrtcTestReset({ itemUid }));
    dispatch(runWebRtcLoadTest(item, collection));
  };

  const handleCancel = () => {
    dispatch(cancelWebRtcLoadTest(itemUid));
  };

  const handleSaveConfig = async () => {
    setSaveState('saving');
    try {
      await dispatch(saveWebRtcLoadTestConfig(item, collection));
      setSaveState('saved');
    } catch (error) {
      setSaveState('error');
    }
  };

  const formatCount = useCallback((value) => formatRoundedValue(value), []);

  const statusInfo = STATUS_LABEL[status];

  return (
    <StyledWrapper className="flex flex-col gap-4 p-4">
      <p className="webrtc-scope-note">
        Simulates real WebRTC calls with a headless browser per call (shared audio: a synthesized tone, not per-caller voice).
        This measures signaling capacity at dozens of concurrent calls, not thousands of requests like the k6-based Perf Test.
      </p>

      <div className="flex gap-4 items-end flex-wrap">
        <div className="flex flex-col gap-1">
          <label className="perf-config-label" htmlFor="webrtc-concurrency">Concurrent Calls</label>
          <input
            id="webrtc-concurrency"
            data-testid="webrtc-concurrency-input"
            type="number"
            min="1"
            max="50"
            className="perf-config-input"
            value={config.targetConcurrency}
            disabled={isActive}
            onChange={handleConfigChange('targetConcurrency')}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="perf-config-label" htmlFor="webrtc-rampup">Ramp-up (s)</label>
          <input
            id="webrtc-rampup"
            data-testid="webrtc-rampup-input"
            type="number"
            min="0"
            className="perf-config-input"
            value={config.rampUpSeconds}
            disabled={isActive}
            onChange={handleConfigChange('rampUpSeconds')}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="perf-config-label" htmlFor="webrtc-call-timeout">Call Timeout (ms)</label>
          <input
            id="webrtc-call-timeout"
            data-testid="webrtc-call-timeout-input"
            type="number"
            min="1000"
            className="perf-config-input"
            value={config.callTimeoutMs}
            disabled={isActive}
            onChange={handleConfigChange('callTimeoutMs')}
          />
        </div>

        {isActive ? (
          <Button
            color="danger"
            icon={<IconX size={16} />}
            onClick={handleCancel}
            disabled={status === 'cancelling'}
            data-testid="webrtc-stop-button"
          >
            Stop
          </Button>
        ) : (
          <Button color="primary" icon={<IconRun size={16} />} onClick={handleRun} data-testid="webrtc-run-button">
            Run
          </Button>
        )}

        <Button
          color="secondary"
          icon={<IconDeviceFloppy size={16} />}
          onClick={handleSaveConfig}
          disabled={isActive || saveState === 'saving'}
          data-testid="webrtc-save-config-button"
        >
          Save Config
        </Button>
      </div>

      {saveState === 'saved' && <p className="perf-status-running" data-testid="webrtc-save-success">Config saved.</p>}
      {saveState === 'error' && <p className="perf-status-error" data-testid="webrtc-save-error">Failed to save config.</p>}

      <CallScriptEditor collection={collection} itemUid={itemUid} callScript={callScript} disabled={isActive} />

      {statusInfo && <p className={statusInfo.className}>{statusInfo.text}</p>}
      {status === 'error' && error && <p className="perf-status-error" data-testid="webrtc-error">{error}</p>}

      {(isActive || isFinished) && (
        <LiveChart title="Concurrent Active Calls" values={concurrentCallsSeries} formatValue={formatCount} />
      )}

      {isFinished && (
        <table>
          <tbody>
            <tr>
              <td className="perf-config-label">Total Calls</td>
              <td>{summary.totalCalls}</td>
            </tr>
            <tr>
              <td className="perf-config-label">Connect Success Rate</td>
              <td>{formatPercent(summary.connectSuccessRate)}</td>
            </tr>
            <tr>
              <td className="perf-config-label">Avg Time to Connect</td>
              <td>{summary.avgConnectMs.toFixed(0)} ms</td>
            </tr>
            {media && (
              <>
                <tr>
                  <td className="perf-config-label">Calls With Audio</td>
                  <td data-testid="webrtc-calls-with-media">
                    {media.callsWithMedia} of {summary.totalCalls}
                  </td>
                </tr>
                <tr>
                  <td className="perf-config-label">Avg Jitter</td>
                  <td>{formatMetric(media.avgJitterMs, (v) => `${v.toFixed(1)} ms`)}</td>
                </tr>
                <tr>
                  <td className="perf-config-label">Avg Round Trip</td>
                  <td>{formatMetric(media.avgRoundTripMs, (v) => `${v.toFixed(0)} ms`)}</td>
                </tr>
                <tr>
                  <td className="perf-config-label">Avg Packet Loss</td>
                  <td>{formatMetric(media.avgPacketLossRate, formatPercent)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      )}

      {(isActive || isFinished) && callResults.length > 0 && (
        <div className="flex flex-col" data-testid="webrtc-call-results">
          <p className="perf-config-label">Call Results</p>
          {callResults
            .filter((result) => result.status !== 'connecting')
            .map((result, index) => (
              <div key={`${result.callId}-${index}`} className="call-result-row flex items-center gap-2">
                <span>{result.callId}</span>
                <span className={`call-status-${result.status}`}>{result.status}</span>
                {result.error && <span className="perf-status-error">{result.error}</span>}
              </div>
            ))}
        </div>
      )}
    </StyledWrapper>
  );
};

export default WebRtcLoadTest;
