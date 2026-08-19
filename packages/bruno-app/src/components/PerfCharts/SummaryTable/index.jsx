import React from 'react';
import StyledWrapper from './StyledWrapper';

const formatMs = (value) => `${value.toFixed(1)} ms`;
const formatPercent = (value) => `${(value * 100).toFixed(2)}%`;
// Null until the traffic has spanned enough time to establish a rate at all.
const formatRps = (value) => (value === null ? '—' : `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} req/s`);

const SummaryTable = ({ summary, error }) => {
  return (
    <StyledWrapper data-testid="perf-summary-table">
      <table>
        <tbody>
          <tr>
            <td className="label">Total Requests</td>
            <td className="value">{summary.requestCount}</td>
          </tr>
          <tr>
            <td className="label">Throughput</td>
            <td className="value" data-testid="perf-summary-throughput">{formatRps(summary.requestsPerSecond)}</td>
          </tr>
          <tr>
            <td className="label">Peak Concurrent Requests</td>
            <td className="value">{summary.peakConcurrentRequests}</td>
          </tr>
          <tr>
            <td className="label">Min Response Time</td>
            <td className="value">{formatMs(summary.minMs)}</td>
          </tr>
          <tr>
            <td className="label">Avg Response Time</td>
            <td className="value">{formatMs(summary.avgMs)}</td>
          </tr>
          <tr>
            {/* Between avg and p95 on purpose: the three read together as "typical, tail, worst", and the
                gap between the median and the average is itself the finding when one is far from the other. */}
            <td className="label">P50 (median)</td>
            <td className="value">{formatMs(summary.p50Ms)}</td>
          </tr>
          <tr>
            <td className="label">P95</td>
            <td className="value">{formatMs(summary.p95Ms)}</td>
          </tr>
          <tr>
            <td className="label">P99</td>
            <td className="value">{formatMs(summary.p99Ms)}</td>
          </tr>
          <tr>
            <td className="label">Max Response Time</td>
            <td className="value">{formatMs(summary.maxMs)}</td>
          </tr>
          <tr>
            <td className="label">Error Rate</td>
            <td className={`value ${summary.errorRate > 0 ? 'status-error' : 'status-ok'}`}>
              {formatPercent(summary.errorRate)}
            </td>
          </tr>
          {error && (
            <tr>
              <td className="label">Error</td>
              <td className="value status-error">{error}</td>
            </tr>
          )}
        </tbody>
      </table>
    </StyledWrapper>
  );
};

export default SummaryTable;
