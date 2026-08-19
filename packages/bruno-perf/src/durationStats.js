const {
  PHASE_FIELD_BY_METRIC,
  createPhaseStats,
  recordPhasePoint,
  mergePhaseStats,
  phaseMeans
} = require('./phaseStats');

// A live run streams one point per metric per request, which is far too much to keep: the app caps
// its buffer so the charts stay cheap. Computing the summary from that capped buffer silently
// reports the tail of the run as the whole of it — a 200-VU run shows the request count of the last
// few hundred requests, and its p95 is the p95 of those.
//
// So counts, sum, min and max are accumulated exactly, and the distribution needed for percentiles is
// kept as a fixed-width histogram. Both are bounded, so they can run for the whole test.

/**
 * Bucket widths follow where the reader's attention is: fine around the sub-second latencies a
 * threshold is usually set at, coarse out in the multi-second tail where only the order of
 * magnitude matters. A reported percentile therefore lands within its bucket's width — ±2 ms under
 * 200 ms, ±10 ms under a second.
 */
const BUCKET_RANGES = [
  { upTo: 200, width: 2 },
  { upTo: 1000, width: 10 },
  { upTo: 10000, width: 100 },
  { upTo: 60000, width: 1000 }
];

const BUCKET_BOUNDS = (() => {
  const bounds = [];
  let from = 0;
  for (const { upTo, width } of BUCKET_RANGES) {
    for (let edge = from + width; edge <= upTo; edge += width) bounds.push(edge);
    from = upTo;
  }
  return bounds;
})();

// Anything past the last bound lands in one overflow bucket; a percentile that falls there is
// reported as that bound, which is why `maxMs` is tracked exactly alongside.
const BUCKET_COUNT = BUCKET_BOUNDS.length + 1;

const bucketIndexFor = (durationMs) => {
  for (let index = 0; index < BUCKET_BOUNDS.length; index++) {
    if (durationMs <= BUCKET_BOUNDS[index]) return index;
  }
  return BUCKET_BOUNDS.length;
};

const createDurationStats = () => ({
  count: 0,
  failedCount: 0,
  sumMs: 0,
  maxMs: 0,
  // Tracked exactly rather than read off the histogram, for the same reason maxMs is: a bucket only
  // bounds the values inside it, so the fastest request would be reported as its bucket's ceiling. It is
  // also the reading the histogram is least able to approximate — the first bucket is 2 ms wide, and the
  // difference between a 0.4 ms and a 1.9 ms best case is the difference between a local hop and a
  // network one. `null` until a request has been seen, since 0 is a real duration.
  minMs: null,
  peakConcurrent: 0,
  // k6 drops a scheduled iteration when an arrival-rate scenario has no VU free to run it. The
  // requests it would have sent are simply absent, so a run that drops is delivering less load
  // than it reports — the number has to travel with the summary or every rate read off it is
  // quietly too low.
  droppedIterations: 0,
  // The window traffic actually spanned, taken from the points themselves rather than the run's
  // wall clock, so k6's startup and compile time don't dilute the throughput.
  firstTimeMs: null,
  lastTimeMs: null,
  buckets: new Array(BUCKET_COUNT).fill(0),
  // Where each request's time went. Carried inside this accumulator rather than beside it so the
  // whole run's numbers stay one object through IPC, redux, and the per-flow merge.
  phases: createPhaseStats()
});

const pointTimeMs = (time) => {
  if (!time) return null;
  const parsed = Date.parse(time);
  return Number.isFinite(parsed) ? parsed : null;
};

const recordTimeSpan = (stats, time) => {
  const timeMs = pointTimeMs(time);
  if (timeMs === null) return;
  if (stats.firstTimeMs === null || timeMs < stats.firstTimeMs) stats.firstTimeMs = timeMs;
  if (stats.lastTimeMs === null || timeMs > stats.lastTimeMs) stats.lastTimeMs = timeMs;
};

/** Folds one streamed metric point into the accumulator. Safe to call on an Immer draft. */
const recordMetricPoint = (stats, point) => {
  if (!point || !Number.isFinite(point.value)) return;

  if (PHASE_FIELD_BY_METRIC[point.metric]) {
    recordPhasePoint(stats.phases, point);
    return;
  }

  if (point.metric === 'http_req_duration') {
    stats.count += 1;
    stats.sumMs += point.value;
    if (point.value > stats.maxMs) stats.maxMs = point.value;
    if (stats.minMs === null || point.value < stats.minMs) stats.minMs = point.value;
    stats.buckets[bucketIndexFor(point.value)] += 1;
    recordTimeSpan(stats, point.time);
    return;
  }

  if (point.metric === 'http_req_failed') {
    if (point.value === 1) stats.failedCount += 1;
    return;
  }

  if (point.metric === 'dropped_iterations') {
    stats.droppedIterations += point.value;
    return;
  }

  if (point.metric === 'vus' && point.value > stats.peakConcurrent) {
    stats.peakConcurrent = point.value;
  }
};

/**
 * The percentile's bucket upper bound, clamped to the largest duration actually seen — reporting a
 * bound above the observed maximum would read as a slower run than happened.
 */
const percentileFromBuckets = (stats, p) => {
  if (!stats.count) return 0;

  const target = Math.ceil((p / 100) * stats.count);
  let seen = 0;
  for (let index = 0; index < stats.buckets.length; index++) {
    seen += stats.buckets[index];
    if (seen >= target) {
      const bound = BUCKET_BOUNDS[index];
      return bound === undefined ? stats.maxMs : Math.min(bound, stats.maxMs);
    }
  }
  return stats.maxMs;
};

/**
 * Requests per second across the window traffic actually spanned.
 *
 * `null` rather than 0 when it can't be derived — a run of one request spans no time, and reporting
 * "0 req/s" for it would read as a throughput measurement instead of the absence of one.
 */
const throughputPerSecond = (count, firstTimeMs, lastTimeMs) => {
  if (!count || firstTimeMs === null || lastTimeMs === null) return null;
  const spanMs = lastTimeMs - firstTimeMs;
  if (spanMs <= 0) return null;
  return count / (spanMs / 1000);
};

/** The same shape `computeSummary` returns, so both paths feed identical consumers. */
const summaryFromStats = (stats) => {
  if (!stats || !stats.count) {
    return {
      requestCount: 0,
      avgMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      minMs: 0,
      maxMs: 0,
      errorRate: 0,
      peakConcurrentRequests: stats?.peakConcurrent || 0,
      requestsPerSecond: null,
      droppedIterations: stats?.droppedIterations || 0,
      phaseMeans: phaseMeans(stats?.phases)
    };
  }

  return {
    requestCount: stats.count,
    avgMs: stats.sumMs / stats.count,
    // The median says what a typical request cost, which an average cannot: one 30-second timeout among
    // a thousand 20 ms requests moves the average and leaves the median where it belongs.
    p50Ms: percentileFromBuckets(stats, 50),
    p95Ms: percentileFromBuckets(stats, 95),
    p99Ms: percentileFromBuckets(stats, 99),
    minMs: stats.minMs === null ? 0 : stats.minMs,
    maxMs: stats.maxMs,
    errorRate: stats.failedCount / stats.count,
    peakConcurrentRequests: stats.peakConcurrent,
    requestsPerSecond: throughputPerSecond(stats.count, stats.firstTimeMs, stats.lastTimeMs),
    droppedIterations: stats.droppedIterations,
    phaseMeans: phaseMeans(stats.phases)
  };
};

// Merging keeps the widths the histogram was accumulated at, so a display bin never splits a
// source bucket — only whole buckets are combined.
const DEFAULT_MAX_BINS = 40;

/**
 * The accumulated histogram, trimmed to the range that actually holds requests and reduced to at
 * most `maxBins` bars.
 *
 * Trimming matters more than it sounds: the buckets span 0–60 s, so an API answering in 40 ms
 * occupies 20 of 321 buckets and an untrimmed chart is a spike against empty space. What the
 * distribution is *for* is the shape within the range observed — two peaks meaning a warm and a
 * cold path is invisible in any percentile.
 */
const bucketDistribution = (stats, { maxBins = DEFAULT_MAX_BINS } = {}) => {
  if (!stats?.count) return [];

  const firstIndex = stats.buckets.findIndex((count) => count > 0);
  if (firstIndex === -1) return [];
  let lastIndex = stats.buckets.length - 1;
  while (stats.buckets[lastIndex] === 0) lastIndex -= 1;

  const occupied = lastIndex - firstIndex + 1;
  const bucketsPerBin = Math.ceil(occupied / maxBins);
  const bins = [];

  for (let start = firstIndex; start <= lastIndex; start += bucketsPerBin) {
    const end = Math.min(start + bucketsPerBin - 1, lastIndex);
    let count = 0;
    for (let index = start; index <= end; index++) count += stats.buckets[index];

    bins.push({
      fromMs: start === 0 ? 0 : BUCKET_BOUNDS[start - 1],
      // The overflow bucket has no upper bound; `null` says "and everything above" rather than
      // inventing a ceiling the data never established.
      toMs: BUCKET_BOUNDS[end] ?? null,
      count
    });
  }

  return bins;
};

/** Merges per-flow accumulators into one run-wide accumulator, for the verdict and history record. */
const mergeDurationStats = (statsList) => {
  const merged = createDurationStats();
  for (const stats of statsList) {
    if (!stats) continue;
    merged.count += stats.count;
    merged.failedCount += stats.failedCount;
    merged.sumMs += stats.sumMs;
    merged.maxMs = Math.max(merged.maxMs, stats.maxMs);
    if (stats.minMs !== null && stats.minMs !== undefined) {
      merged.minMs = merged.minMs === null ? stats.minMs : Math.min(merged.minMs, stats.minMs);
    }
    merged.peakConcurrent = Math.max(merged.peakConcurrent, stats.peakConcurrent);
    merged.droppedIterations += stats.droppedIterations || 0;
    // The run's traffic window is the union of its flows', so throughput derived from the merge is
    // the run's rate — not the sum of per-flow rates measured over different windows.
    if (stats.firstTimeMs !== null && stats.firstTimeMs !== undefined) {
      merged.firstTimeMs = merged.firstTimeMs === null ? stats.firstTimeMs : Math.min(merged.firstTimeMs, stats.firstTimeMs);
    }
    if (stats.lastTimeMs !== null && stats.lastTimeMs !== undefined) {
      merged.lastTimeMs = merged.lastTimeMs === null ? stats.lastTimeMs : Math.max(merged.lastTimeMs, stats.lastTimeMs);
    }
    stats.buckets.forEach((count, index) => {
      merged.buckets[index] += count;
    });
  }
  merged.phases = mergePhaseStats(statsList.map((stats) => stats?.phases));
  return merged;
};

module.exports = {
  createDurationStats,
  recordMetricPoint,
  summaryFromStats,
  mergeDurationStats,
  bucketDistribution,
  throughputPerSecond,
  BUCKET_COUNT
};
