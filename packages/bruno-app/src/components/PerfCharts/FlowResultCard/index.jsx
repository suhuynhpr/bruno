import React from 'react';
import { summaryFromStats, accumulatedFailures } from '@usebruno/perf';
import MetricTile from 'components/PerfCharts/MetricTile';
import FailureBreakdown from 'components/PerfCharts/FailureBreakdown';
import StyledWrapper from './StyledWrapper';

const seriesOf = (metrics, metric) => metrics.filter((point) => point.metric === metric).map((point) => point.value);

const formatMs = (value) => value.toFixed(0);
const formatPercent = (value) => `${(value * 100).toFixed(2)}%`;
// Null until this flow's traffic has spanned enough time to establish a rate.
const formatRps = (value) => (value === null ? '—' : value >= 100 ? value.toFixed(0) : value.toFixed(1));

/**
 * A finished or in-flight flow, as a strip of readings.
 *
 * k6 evaluates thresholds across the whole run, not per flow, so a flow's own p95 or error rate is
 * not what k6 failed on. Comparing each flow against the run's thresholds anyway is what answers
 * the question the verdict raises — *which* flow is responsible — so the two threshold-bearing
 * readings lead the strip and turn red when this flow is over the line.
 *
 * Concurrency is deliberately absent: k6's `vus` gauge is untagged by scenario, so there is no
 * per-flow value to report — it belongs to the run, and lives on the run's own strip.
 */
const FlowResultCard = ({ name, weightPercent, metrics = [], stats, failures, thresholds, isLive }) => {
  // Numbers come from the run-long accumulator; `metrics` is the capped chart buffer, so it only
  // feeds the sparklines — reading counts off it would report the tail of the run as the whole.
  const summary = summaryFromStats(stats);
  const durations = seriesOf(metrics, 'http_req_duration');
  const requests = seriesOf(metrics, 'http_reqs');

  const p95Breached = summary.p95Ms > thresholds.p95Ms;
  const errorBreached = summary.errorRate > thresholds.maxErrorRate;
  const stateFor = (breached) => (breached ? 'breach' : isLive ? 'live' : 'good');

  return (
    <StyledWrapper data-testid={`flow-result-${name}`}>
      <header className="flow-result-header">
        <h4 className="flow-result-name">{name}</h4>
        <span className="flow-result-weight">{weightPercent}% of traffic</span>
      </header>

      <div className="flow-result-tiles">
        <MetricTile
          label="p95"
          value={formatMs(summary.p95Ms)}
          unit="ms"
          series={durations}
          emphasis="lead"
          state={stateFor(p95Breached)}
          hint={`≤ ${thresholds.p95Ms} ms`}
        />
        <MetricTile
          label="Error rate"
          value={formatPercent(summary.errorRate)}
          emphasis="lead"
          state={stateFor(errorBreached)}
          hint={`≤ ${formatPercent(thresholds.maxErrorRate)}`}
        />
        <MetricTile label="Requests" value={summary.requestCount} series={requests} />
        <MetricTile
          label="Throughput"
          value={formatRps(summary.requestsPerSecond)}
          unit={summary.requestsPerSecond === null ? '' : '/s'}
          series={requests}
        />
        <MetricTile label="Min" value={formatMs(summary.minMs)} unit="ms" series={durations} />
        <MetricTile label="Avg" value={formatMs(summary.avgMs)} unit="ms" series={durations} />
        <MetricTile label="p50" value={formatMs(summary.p50Ms)} unit="ms" series={durations} />
        <MetricTile label="p99" value={formatMs(summary.p99Ms)} unit="ms" series={durations} />
        <MetricTile label="Max" value={formatMs(summary.maxMs)} unit="ms" series={durations} />
      </div>

      <FailureBreakdown failures={accumulatedFailures(failures)} />
    </StyledWrapper>
  );
};

export default FlowResultCard;
