import React from 'react';
import { IconInfoCircle } from '@tabler/icons';
import { phaseBreakdown } from '@usebruno/perf';
import StyledWrapper from './StyledWrapper';

const formatMs = (value) => (value >= 100 ? value.toFixed(0) : value.toFixed(1));
const formatPercent = (share) => `${(share * 100).toFixed(0)}%`;

// Below this a slice is still listed with its figure, but its bar would be a sliver too thin to
// carry a label, so the label is dropped rather than overlapping its neighbour.
const MIN_LABELLED_SHARE = 0.08;

// A connection cost worth naming. Under this it is ordinary keep-alive overhead; above it, the run
// is spending real time on connections and the p95 threshold cannot see any of it.
const NOTABLE_BLOCKED_SHARE = 0.15;

/**
 * Where the average request's time went.
 *
 * A latency number says how long, never *what* was long — and the two answers lead opposite ways. A
 * p95 of 3200 ms that is almost all `Server` is the target's own processing; the same 3200 ms spent
 * almost entirely on `Connection` is the caller exhausting its connection pool, and the target was
 * never the problem. Nothing else in the panel separates those.
 *
 * The figures are means, because only means are additive: percentiles per phase would not sum to
 * the percentile they appear to explain.
 */
const LatencyPhases = ({ phaseMeans }) => {
  const breakdown = phaseBreakdown(phaseMeans);
  if (!breakdown) return null;

  const blockedShare = breakdown.segments.find((segment) => segment.field === 'blockedMs')?.share ?? 0;
  const isBlockedNotable = blockedShare >= NOTABLE_BLOCKED_SHARE;

  return (
    <StyledWrapper className="flex flex-col gap-2" data-testid="perf-latency-phases">
      <div className="flex items-baseline justify-between">
        <span className="phases-title">Where the time went</span>
        <span className="phases-total" data-testid="perf-phases-total">
          {formatMs(breakdown.totalMeanMs)} ms average
        </span>
      </div>

      <div className="phases-bar" role="presentation">
        {breakdown.segments.map((segment) => (
          <div
            key={segment.field}
            className={`phases-slice slice-${segment.field}`}
            style={{ flexGrow: segment.meanMs, flexBasis: 0 }}
            title={`${segment.label}: ${formatMs(segment.meanMs)} ms (${formatPercent(segment.share)}) — ${segment.hint}`}
          >
            {segment.share >= MIN_LABELLED_SHARE && <span className="phases-slice-label">{formatPercent(segment.share)}</span>}
          </div>
        ))}
      </div>

      <ul className="phases-legend">
        {breakdown.segments.map((segment) => (
          <li key={segment.field} data-testid={`perf-phase-${segment.field}`}>
            <span className={`phases-dot slice-${segment.field}`} aria-hidden="true" />
            <span className="phases-legend-label">{segment.label}</span>
            <span className="phases-legend-value">{formatMs(segment.meanMs)} ms</span>
          </li>
        ))}
      </ul>

      {/* The gap between the two totals is exactly what a p95 threshold cannot measure, which is
          only worth a sentence when it is large enough to change a conclusion. */}
      {isBlockedNotable && (
        <p className="phases-note" data-testid="perf-phases-connection-note">
          <IconInfoCircle size={13} className="flex-shrink-0" />
          <span>
            {formatPercent(blockedShare)} of the average request went on acquiring a connection
            (of which TLS {formatMs(breakdown.tlsMeanMs)} ms, TCP {formatMs(breakdown.connectingMeanMs)} ms). Thresholds
            are measured against the request itself — {formatMs(breakdown.requestMeanMs)} ms here — so this time
            is invisible to the p95 verdict.
          </span>
        </p>
      )}
    </StyledWrapper>
  );
};

export default LatencyPhases;
