import React, { useState } from 'react';
import { IconDownload, IconUpload, IconTrash, IconPin, IconPinned, IconFileText, IconEye } from '@tabler/icons';
import Button from 'ui/Button/index';
import { compareRuns, isComparableTo } from '@usebruno/perf';
import RunDetailModal from './RunDetailModal';
import StyledWrapper from './StyledWrapper';

// A change smaller than this is noise between two runs of the same test, not a signal.
const SIGNIFICANT_DELTA = 0.05;

const Delta = ({ current, reference, metric }) => {
  const delta = compareRuns(current, reference, metric);
  if (delta === null || Math.abs(delta) < SIGNIFICANT_DELTA) return null;

  return (
    <span className={delta > 0 ? 'run-delta-worse' : 'run-delta-better'}>
      {' '}
      {delta > 0 ? '▲' : '▼'}
      {Math.abs(delta * 100).toFixed(0)}%
    </span>
  );
};

const formatTime = (epochMs) => new Date(epochMs).toLocaleString();

const describeContext = ({ environmentName, targets, git }) =>
  [
    `Environment: ${environmentName || 'none selected'}`,
    targets?.length ? `Targets: ${targets.join(', ')}` : 'Targets: derived from values only known at runtime',
    git ? `Commit: ${git.commit}${git.branch ? ` on ${git.branch}` : ''}${git.dirty ? ' — with uncommitted changes' : ''}` : null
  ]
    .filter(Boolean)
    .join('\n');

/**
 * Which system this run measured. Read together with the row above it: the environment is why a run 40%
 * slower than its predecessor may not be a regression at all.
 */
const RunContext = ({ context }) => {
  if (!context) return <span className="run-context-unknown">—</span>;

  const { environmentName, git } = context;

  return (
    <span className="run-context" title={describeContext(context)}>
      <span className={environmentName ? '' : 'run-context-unknown'}>{environmentName || 'no env'}</span>
      {git && (
        <span className="run-commit">
          {git.commit}
          {/* A commit recorded against a modified tree does not describe what ran; unmarked it points a
              later reader at code that was never measured. */}
          {git.dirty && <span className="run-commit-dirty" aria-label="with uncommitted changes">+</span>}
        </span>
      )}
    </span>
  );
};

/**
 * Why a run carries no comparison. Without saying so the reader cannot tell a run that held steady from
 * one whose reference measured something else entirely.
 */
const IncomparableNote = ({ current, reference }) => {
  if (!reference || isComparableTo(current, reference)) return null;

  return (
    <span
      className="run-incomparable"
      title="This run and the one it is measured against used a different environment or reached different hosts, so the difference between them would not describe a change in one system."
    >
      {' '}
      ≠
    </span>
  );
};

/**
 * Past runs of this test, newest first. The streamed metrics only live for the current run, so
 * this is what turns the feature from a one-off probe into something that can show a regression.
 *
 * By default every row is compared against the run before it, which catches a step change and misses a
 * drift: three percent slower per run is noise ten times over and a third slower by the end. Pinning a
 * run switches every comparison to that fixed reference, which is the only way that drift shows up as a
 * number at all.
 */
const RunHistory = ({ runs, baseline, disabled, onExport, onExportReport, onExportRunReport, onExportRunJson, onImport, onClear, onPin }) => {
  // Which run's detail modal is open. On the component, not in the store: a closed modal is
  // nothing anyone else needs to know about.
  const [openRunUid, setOpenRunUid] = useState(null);
  const openRun = openRunUid ? runs.find((run) => run.runUid === openRunUid) : null;

  return (
    <StyledWrapper className="flex flex-col gap-2" data-testid="perf-run-history">
      <div className="flex items-center justify-between gap-2">
        <span className="run-history-title">Run History</span>
        <div className="flex items-center gap-2">
          {onExportReport && (
            <Button
              color="secondary"
              size="sm"
              icon={<IconFileText size={14} />}
              disabled={disabled || !runs.length}
              onClick={onExportReport}
              data-testid="perf-export-report"
            >
              Export report
            </Button>
          )}
          <Button
            color="secondary"
            size="sm"
            icon={<IconDownload size={14} />}
            disabled={disabled || !runs.length}
            onClick={onExport}
            data-testid="perf-export-runs"
          >
            Export JSON
          </Button>
          {onImport && (
            <Button
              color="secondary"
              size="sm"
              icon={<IconUpload size={14} />}
              disabled={disabled}
              onClick={onImport}
              data-testid="perf-import-runs"
            >
              Import JSON
            </Button>
          )}
          <Button
            color="secondary"
            size="sm"
            icon={<IconTrash size={14} />}
            disabled={disabled || !runs.length}
            onClick={onClear}
            data-testid="perf-clear-runs"
          >
            Clear
          </Button>
        </div>
      </div>

      {/* Which reference the percentages describe. The same "▲12%" means two different things depending on
        it, so the table says which is in force rather than leaving the reader to assume. */}
      {baseline && (
        <p className="run-baseline-note" data-testid="perf-baseline-note">
          Compared against the run pinned on {formatTime(baseline.startedAt)}, not against the run before each.
        </p>
      )}

      {!runs.length ? (
        <p className="run-history-empty">No past runs yet — finish a run and it lands here.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Verdict</th>
              <th>Requests</th>
              <th>p95</th>
              <th>Errors</th>
              <th>Load</th>
              <th>Where</th>
              <th aria-label="Baseline" />
            </tr>
          </thead>
          <tbody>
            {runs.map((run, index) => {
              const isBaseline = baseline?.runUid === run.runUid;
              // The baseline is the reference, so it has nothing to be measured against — and once one is
              // pinned, every other row is measured against it instead of against its predecessor.
              const reference = isBaseline ? undefined : baseline || runs[index + 1];

              return (
                <tr key={run.runUid} className={isBaseline ? 'is-baseline' : ''} data-testid={`perf-run-row-${run.runUid}`}>
                  <td>{formatTime(run.startedAt)}</td>
                  <td className={`run-verdict-${run.verdict}`}>{run.verdict}</td>
                  <td>{run.summary?.requestCount ?? '—'}</td>
                  <td>
                    {run.summary ? `${run.summary.p95Ms.toFixed(0)} ms` : '—'}
                    <Delta current={run} reference={reference} metric="p95Ms" />
                    <IncomparableNote current={run} reference={reference} />
                  </td>
                  <td>
                    {run.summary ? `${(run.summary.errorRate * 100).toFixed(1)}%` : '—'}
                    <Delta current={run} reference={reference} metric="errorRate" />
                  </td>
                  <td>
                    {run.config?.loadModel === 'arrival-rate'
                      ? `${run.config.targetRate}/s`
                      : `${run.config?.vus} VUs`}
                  </td>
                  <td>
                    <RunContext context={run.context} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="run-view"
                      title="View this run's full detail"
                      aria-label="View run detail"
                      onClick={() => setOpenRunUid(run.runUid)}
                      data-testid={`perf-run-view-${run.runUid}`}
                    >
                      <IconEye size={14} />
                    </button>
                    <button
                      type="button"
                      className={`run-pin${isBaseline ? ' is-pinned' : ''}`}
                      disabled={disabled}
                      title={isBaseline ? 'Stop comparing against this run' : 'Compare every run against this one'}
                      aria-label={isBaseline ? 'Unpin this baseline' : 'Pin this run as the baseline'}
                      onClick={() => onPin(isBaseline ? null : run)}
                      data-testid={`perf-pin-run-${run.runUid}`}
                    >
                      {isBaseline ? <IconPinned size={14} /> : <IconPin size={14} />}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {openRun && (
        <RunDetailModal
          run={openRun}
          onClose={() => setOpenRunUid(null)}
          onExportReport={onExportRunReport}
          onExportJson={onExportRunJson}
        />
      )}
    </StyledWrapper>
  );
};

export default RunHistory;
