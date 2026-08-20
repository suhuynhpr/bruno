import React from 'react';
import { IconFileText, IconDownload } from '@tabler/icons';
import Modal from 'components/Modal/index';
import Button from 'ui/Button/index';
import StyledWrapper from './StyledWrapper';

const formatMs = (value) => (Number.isFinite(value) ? `${Math.round(value)} ms` : '—');
const formatPercent = (rate) => (Number.isFinite(rate) ? `${(rate * 100).toFixed(2)}%` : '—');

const PHASE_LABELS = {
  blockedMs: 'Queued',
  connectingMs: 'Connecting',
  tlsMs: 'TLS',
  sendingMs: 'Sending',
  waitingMs: 'Server',
  receivingMs: 'Receiving'
};

/** The phases as shares of their sum, largest first, so the dominant cost reads at the top. */
const phaseRows = (phaseMeans) => {
  if (!phaseMeans) return [];
  const entries = Object.entries(phaseMeans).filter(([, value]) => Number.isFinite(value));
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (total <= 0) return [];
  return entries
    .map(([key, value]) => ({ label: PHASE_LABELS[key] || key, valueMs: value, share: value / total }))
    .sort((a, b) => b.valueMs - a.valueMs);
};

/**
 * Everything one recorded run can say for itself: load shape, verdict against the limits in force
 * at the time, the full percentile spread, where request time went, and — for runs recorded with
 * the enriched history — per-endpoint readings and failure reasons. This is the review surface:
 * the table row says a run failed, this says why.
 */
const RunDetailModal = ({ run, onClose, onExportReport, onExportJson }) => {
  if (!run) return null;

  const summary = run.summary || {};
  const thresholds = run.config?.thresholds || {};
  const phases = phaseRows(summary.phaseMeans);

  return (
    <Modal size="lg" title={`Run — ${new Date(run.startedAt).toLocaleString()}`} handleCancel={onClose} hideFooter>
      <StyledWrapper className="flex flex-col gap-4" data-testid="perf-run-detail">
        {(onExportReport || onExportJson) && (
          <div className="run-detail-actions">
            {onExportReport && (
              <Button
                color="secondary"
                size="sm"
                icon={<IconFileText size={14} />}
                onClick={() => onExportReport(run)}
                data-testid="perf-run-export-report"
              >
                Export report
              </Button>
            )}
            {onExportJson && (
              <Button
                color="secondary"
                size="sm"
                icon={<IconDownload size={14} />}
                onClick={() => onExportJson(run)}
                data-testid="perf-run-export-json"
              >
                Export JSON
              </Button>
            )}
          </div>
        )}
        <div className="run-detail-facts">
          <span className={`run-detail-verdict is-${run.verdict}`}>{run.verdict}</span>
          <span>
            {run.config?.loadModel === 'rate' ? `${run.config.targetRate} req/s target` : `${run.config?.vus} VUs`}
            {' · '}{run.config?.durationSeconds}s
          </span>
          {run.context && (
            <span className="run-detail-context">
              {run.context.environmentName || 'no env'}
              {run.context.targets?.length ? ` → ${run.context.targets.join(', ')}` : ''}
              {run.context.git ? ` @ ${run.context.git.commit}${run.context.git.dirty ? '+' : ''}` : ''}
            </span>
          )}
        </div>

        {run.error && <p className="run-detail-error">{run.error}</p>}

        <table>
          <tbody>
            <tr><th>Requests</th><td>{summary.requestCount ?? '—'}</td><th>Throughput</th><td>{Number.isFinite(summary.requestsPerSecond) ? `${summary.requestsPerSecond.toFixed(1)}/s` : '—'}</td></tr>
            <tr>
              <th>p50</th><td>{formatMs(summary.p50Ms)}</td>
              <th>p95</th>
              <td className={Number.isFinite(thresholds.p95Ms) && summary.p95Ms > thresholds.p95Ms ? 'is-breach' : ''}>
                {formatMs(summary.p95Ms)}
                {Number.isFinite(thresholds.p95Ms) && <span className="run-detail-limit"> / limit {thresholds.p95Ms} ms</span>}
              </td>
            </tr>
            <tr><th>p99</th><td>{formatMs(summary.p99Ms)}</td><th>Max</th><td>{formatMs(summary.maxMs)}</td></tr>
            <tr>
              <th>Error rate</th>
              <td className={Number.isFinite(thresholds.maxErrorRate) && summary.errorRate > thresholds.maxErrorRate ? 'is-breach' : ''}>
                {formatPercent(summary.errorRate)}
                {Number.isFinite(thresholds.maxErrorRate) && <span className="run-detail-limit"> / limit {formatPercent(thresholds.maxErrorRate)}</span>}
              </td>
              <th>Peak concurrency</th><td>{summary.peakConcurrentRequests ?? '—'}</td>
            </tr>
          </tbody>
        </table>

        {phases.length > 0 && (
          <section>
            <h4 className="run-detail-heading">Where request time went</h4>
            <div className="run-detail-phases">
              {phases.map((phase) => (
                <div key={phase.label} className="run-detail-phase">
                  <span className="run-detail-phase-label">{phase.label}</span>
                  <div className="run-detail-phase-bar">
                    <div className="run-detail-phase-fill" style={{ width: `${Math.max(phase.share * 100, 1)}%` }} />
                  </div>
                  <span className="run-detail-phase-value">{formatMs(phase.valueMs)} · {(phase.share * 100).toFixed(0)}%</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {run.endpoints?.length > 0 && (
          <section>
            <h4 className="run-detail-heading">Endpoints</h4>
            <table>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Requests</th>
                  <th>Min ms</th>
                  <th>Avg ms</th>
                  <th>p50 ms</th>
                  <th>p95</th>
                  <th>p99 ms</th>
                  <th>Max ms</th>
                  <th>Errors</th>
                  <th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {run.endpoints.map((entry) => (
                  <tr key={entry.endpoint} className={entry.breached ? 'is-breach-row' : ''}>
                    <td>{entry.endpoint}</td>
                    <td>{entry.summary?.requestCount ?? '—'}</td>
                    <td>{formatMs(entry.summary?.minMs)}</td>
                    <td>{formatMs(entry.summary?.avgMs)}</td>
                    <td>{formatMs(entry.summary?.p50Ms)}</td>
                    <td>
                      {formatMs(entry.summary?.p95Ms)}
                      {Number.isFinite(entry.limits?.p95Ms) && <span className="run-detail-limit"> / {Math.round(entry.limits.p95Ms)} ms</span>}
                    </td>
                    <td>{formatMs(entry.summary?.p99Ms)}</td>
                    <td>{formatMs(entry.summary?.maxMs)}</td>
                    <td>{formatPercent(entry.summary?.errorRate)}</td>
                    <td>{entry.breached ? 'breached' : 'ok'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {run.failures?.length > 0 && (
          <section>
            <h4 className="run-detail-heading">Failures</h4>
            <ul className="run-detail-failures">
              {run.failures.map((reason) => (
                <li key={reason.reason}>
                  <span className="run-detail-failure-count">{reason.count}×</span> {reason.reason}
                  {reason.endpoints?.length > 0 && (
                    <span className="run-detail-limit"> — {reason.endpoints.map((entry) => `${entry.endpoint} (${entry.count})`).join(', ')}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {!run.endpoints && !run.failures && (
          <p className="run-detail-note">
            Recorded before per-endpoint detail was kept — newer runs also carry endpoint readings and failure reasons.
          </p>
        )}
      </StyledWrapper>
    </Modal>
  );
};

export default RunDetailModal;
