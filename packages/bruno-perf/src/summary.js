const { throughputPerSecond } = require('./durationStats');
const { createPhaseStats, recordPhasePoint, phaseMeans } = require('./phaseStats');

const percentile = (sortedValues, p) => {
  if (!sortedValues.length) return 0;
  const index = Math.min(sortedValues.length - 1, Math.floor((p / 100) * sortedValues.length));
  return sortedValues[index];
};

/**
 * k6 emits one Point per metric per request; durations and failures arrive as
 * separate points sharing no common request id in the streamed json output,
 * so error rate is derived from the ratio of failed to total duration points.
 */
const computeSummary = (metrics) => {
  const durationPoints = metrics.filter((m) => m.metric === 'http_req_duration');
  const durations = durationPoints.map((m) => m.value).sort((a, b) => a - b);
  const failures = metrics.filter((m) => m.metric === 'http_req_failed');
  const concurrentRequests = metrics.filter((m) => m.metric === 'vus').map((m) => m.value);
  const requestCount = durations.length;
  const failedCount = failures.filter((m) => m.value === 1).length;
  const peakConcurrentRequests = concurrentRequests.length ? Math.max(...concurrentRequests) : 0;
  const droppedIterations = metrics
    .filter((m) => m.metric === 'dropped_iterations')
    .reduce((sum, m) => sum + (Number.isFinite(m.value) ? m.value : 0), 0);

  const times = durationPoints.map((m) => Date.parse(m.time)).filter(Number.isFinite);
  const requestsPerSecond = times.length
    ? throughputPerSecond(requestCount, Math.min(...times), Math.max(...times))
    : null;

  const phaseStats = createPhaseStats();
  for (const point of metrics) recordPhasePoint(phaseStats, point);

  if (!requestCount) {
    return {
      requestCount: 0,
      avgMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      minMs: 0,
      maxMs: 0,
      errorRate: 0,
      peakConcurrentRequests,
      requestsPerSecond: null,
      droppedIterations,
      phaseMeans: phaseMeans(phaseStats)
    };
  }

  return {
    requestCount,
    avgMs: durations.reduce((sum, v) => sum + v, 0) / requestCount,
    p50Ms: percentile(durations, 50),
    p95Ms: percentile(durations, 95),
    p99Ms: percentile(durations, 99),
    // Read off the sorted list rather than through `percentile`, which floors to an index and would
    // return the same value for p0 as for the first element anyway — this says what it means.
    minMs: durations[0],
    maxMs: durations[durations.length - 1],
    errorRate: requestCount ? failedCount / requestCount : 0,
    peakConcurrentRequests,
    requestsPerSecond,
    droppedIterations,
    phaseMeans: phaseMeans(phaseStats)
  };
};

module.exports = { computeSummary };
