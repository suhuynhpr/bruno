import React from 'react';
import { IconCheck, IconAlertTriangle } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

const formatPercent = (value) => `${(value * 100).toFixed(2)}%`;

/**
 * A finished run's pass/fail result against its configured thresholds.
 *
 * k6 reports only *that* a threshold broke, so the breach is re-derived here from the summary to
 * name which reading crossed which limit. Without that the verdict sends the reader off to compare
 * seven numbers against two settings on another part of the panel to learn what it already knows.
 */
const Verdict = ({ thresholdsFailed, summary, thresholds, breachedEndpoints = [], failedAssertions = [] }) => {
  const breaches = [];

  // An assertion is the one breach no reading below can account for: a run whose every response was a
  // fast 200 carrying the wrong body sits inside both run-wide limits and inside every endpoint's, so
  // without this the verdict falls back to "a threshold was breached" and names nothing.
  if (failedAssertions.length) {
    breaches.push(
      `${failedAssertions.length === 1 ? 'assertion' : 'assertions'} failed: ${failedAssertions
        .map(({ endpoint, check }) => `${endpoint} — ${check}`)
        .join(', ')}`
    );
  }

  // k6's exit code says a threshold broke but never which; with per-endpoint limits in play the
  // run-wide readings below can both sit inside their limits while an endpoint is over its own.
  if (breachedEndpoints.length) {
    breaches.push(
      `${breachedEndpoints.length === 1 ? 'endpoint' : 'endpoints'} over limit: ${breachedEndpoints.join(', ')}`
    );
  }

  if (summary && thresholds) {
    if (summary.p95Ms > thresholds.p95Ms) {
      breaches.push(`p95 ${summary.p95Ms.toFixed(0)} ms over the ${thresholds.p95Ms} ms limit`);
    }
    if (summary.errorRate > thresholds.maxErrorRate) {
      breaches.push(`errors ${formatPercent(summary.errorRate)} over the ${formatPercent(thresholds.maxErrorRate)} limit`);
    }
  }

  return (
    <StyledWrapper $passed={!thresholdsFailed} data-testid="perf-verdict">
      <span className="verdict-badge">
        {thresholdsFailed ? <IconAlertTriangle size={14} /> : <IconCheck size={14} />}
        {thresholdsFailed ? 'Failed' : 'Passed'}
      </span>
      <span className="verdict-detail">
        {thresholdsFailed
          ? breaches.length
            ? breaches.join(' · ')
            : 'A configured threshold was breached.'
          : summary
            ? `p95 ${summary.p95Ms.toFixed(0)} ms and errors ${formatPercent(summary.errorRate)}, both within limits`
            : 'All thresholds met.'}
      </span>
    </StyledWrapper>
  );
};

export default Verdict;
