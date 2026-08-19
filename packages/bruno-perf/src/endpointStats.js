const { createDurationStats, recordMetricPoint, summaryFromStats, mergeDurationStats } = require('./durationStats');

/**
 * Per-endpoint readings, keyed by k6's `name` tag.
 *
 * k6 evaluates per-endpoint thresholds itself and reports only *that* one broke, via the run's exit
 * code. Naming which endpoint broke means holding the same accumulator per endpoint that the run
 * holds overall — a global p95 cannot answer it, because an endpoint over its own limit can sit
 * well inside a run-wide one.
 *
 * Cardinality is bounded by the number of steps: the generated script sets `name` to the step's
 * name (see nameTagFor), one value per step. Points with no `name` tag — the `vus` gauge,
 * `dropped_iterations` — belong to the run rather than an endpoint and are skipped.
 */
const createEndpointStats = () => ({});

const recordEndpointPoint = (byEndpoint, point) => {
  const name = point?.tags?.name;
  if (!name) return;

  if (!byEndpoint[name]) byEndpoint[name] = createDurationStats();
  recordMetricPoint(byEndpoint[name], point);
};

const mergeEndpointStats = (byEndpointList) => {
  const merged = createEndpointStats();
  const namesByEndpoint = {};

  for (const byEndpoint of byEndpointList) {
    for (const [name, stats] of Object.entries(byEndpoint || {})) {
      if (!namesByEndpoint[name]) namesByEndpoint[name] = [];
      namesByEndpoint[name].push(stats);
    }
  }

  for (const [name, statsList] of Object.entries(namesByEndpoint)) {
    merged[name] = mergeDurationStats(statsList);
  }
  return merged;
};

/**
 * Each endpoint's summary alongside the limits it was measured against, sorted slowest first so the
 * endpoint responsible for a failed run reads at the top.
 *
 * `limits` come from the same declarations the generated script was built from, so a row's verdict
 * here matches the one k6 reached. An endpoint with no declared limit still gets a row — it is part
 * of the run's behaviour whether or not anyone set a bar for it — with `breached` left false.
 */
const endpointSummaries = (byEndpoint, limitsByEndpoint = {}) =>
  Object.entries(byEndpoint || {})
    .map(([endpoint, stats]) => {
      const summary = summaryFromStats(stats);
      const limits = limitsByEndpoint[endpoint] || {};
      const p95Breached = Number.isFinite(limits.p95Ms) && summary.p95Ms > limits.p95Ms;
      const errorBreached = Number.isFinite(limits.maxErrorRate) && summary.errorRate > limits.maxErrorRate;

      return { endpoint, summary, limits, p95Breached, errorBreached, breached: p95Breached || errorBreached };
    })
    .sort((a, b) => b.summary.p95Ms - a.summary.p95Ms);

module.exports = {
  createEndpointStats,
  recordEndpointPoint,
  mergeEndpointStats,
  endpointSummaries
};
