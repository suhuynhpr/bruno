import React, { useState } from 'react';
import { IconAlertTriangle } from '@tabler/icons';
import SampleModal from './SampleModal';
import StyledWrapper from './StyledWrapper';

// Bare numbers, with the unit in the column header: five latency columns per row repeating " ms" is
// noise the reader has to look past to compare them.
const formatMs = (value) => value.toFixed(0);
const formatPercent = (value) => `${(value * 100).toFixed(2)}%`;

/**
 * Each endpoint the run touched, measured against its own limit.
 *
 * k6 reports only *that* a threshold broke — the run's exit code carries no name — so with
 * per-endpoint limits in play the verdict alone leaves the reader to guess which one. These rows
 * are grouped by the same `name` tag k6 scoped the threshold to, so a breach here is the breach k6
 * acted on rather than a recomputation that might disagree with it.
 *
 * Endpoints without a declared limit are still listed: they are part of how the run behaved, and
 * an unbounded endpoint sitting at the top of a table sorted by p95 is often the finding.
 */
const EndpointResults = ({ endpoints, samplesByEndpoint = {}, onOpenEnvironmentSettings }) => {
  const [openEndpoint, setOpenEndpoint] = useState(null);

  if (!endpoints?.length) return null;

  const openSample = openEndpoint ? samplesByEndpoint[openEndpoint] : null;

  return (
    <StyledWrapper data-testid="perf-endpoint-results">
      {openSample && (
        <SampleModal
          endpoint={openEndpoint}
          sample={openSample}
          onClose={() => setOpenEndpoint(null)}
          onOpenEnvironmentSettings={onOpenEnvironmentSettings && (() => {
            // Closed first: the settings open as a tab, and leaving the modal up would hide the thing the
            // reader was sent to fix.
            setOpenEndpoint(null);
            onOpenEnvironmentSettings();
          })}
        />
      )}
      <table>
        <thead>
          <tr>
            <th>Endpoint</th>
            <th className="numeric">Requests</th>
            {/* Fastest to slowest, so the row reads as a distribution rather than a list of numbers: the
                gap between min and p99 is what says whether an endpoint is consistently slow or only
                sometimes. */}
            <th className="numeric">Min<span className="unit">ms</span></th>
            <th className="numeric">Avg<span className="unit">ms</span></th>
            <th className="numeric">p95<span className="unit">ms</span></th>
            <th className="numeric">p99<span className="unit">ms</span></th>
            <th className="numeric">Max<span className="unit">ms</span></th>
            <th className="numeric">Errors</th>
            <th>Detail</th>
            <th aria-label="Recorded request" />
          </tr>
        </thead>
        <tbody>
          {endpoints.map(({ endpoint, summary, limits, p95Breached, errorBreached, breached }) => (
            <tr key={endpoint} className={breached ? 'is-breached' : ''} data-testid={`perf-endpoint-row-${endpoint}`}>
              <td className="endpoint-name" title={endpoint}>
                {breached && <IconAlertTriangle size={12} className="flex-shrink-0" />}
                {endpoint}
              </td>
              <td className="numeric">{summary.requestCount}</td>
              <td className="numeric">{formatMs(summary.minMs)}</td>
              <td className="numeric">{formatMs(summary.avgMs)}</td>
              {/* Only p95 and the error rate carry a breach state: they are the only two an endpoint can
                  declare a limit on, so marking the others would suggest a bar that was never set. */}
              <td className={`numeric${p95Breached ? ' is-over' : ''}`}>{formatMs(summary.p95Ms)}</td>
              <td className="numeric">{formatMs(summary.p99Ms)}</td>
              <td className="numeric">{formatMs(summary.maxMs)}</td>
              <td className={`numeric${errorBreached ? ' is-over' : ''}`}>{formatPercent(summary.errorRate)}</td>
              <td className="endpoint-sample">
                {/* Only offered where a sample exists: the script records one per endpoint on its first
                    iteration, so an endpoint whose first iteration failed to log has none. */}
                {samplesByEndpoint[endpoint] ? (
                  <button
                    type="button"
                    className="endpoint-sample-open"
                    onClick={() => setOpenEndpoint(endpoint)}
                    data-testid={`perf-endpoint-sample-${endpoint}`}
                  >
                    View
                  </button>
                ) : null}
              </td>
              <td className="endpoint-limit">
                {Number.isFinite(limits.p95Ms) || Number.isFinite(limits.maxErrorRate) ? (
                  [
                    Number.isFinite(limits.p95Ms) ? `p95 < ${limits.p95Ms} ms` : null,
                    Number.isFinite(limits.maxErrorRate) ? `errors < ${formatPercent(limits.maxErrorRate)}` : null
                  ]
                    .filter(Boolean)
                    .join(' · ')
                ) : (
                  <span className="endpoint-unbounded">none set</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </StyledWrapper>
  );
};

export default EndpointResults;
