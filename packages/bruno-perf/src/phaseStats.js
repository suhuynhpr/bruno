/**
 * Where a request's time actually went.
 *
 * A single latency figure can't distinguish a slow service from a saturated connection pool, which
 * is the difference between "the API is slow" and "we are asking it wrong". k6 already measures the
 * split; these are the relationships it holds to, verified against k6 v2.2.0 rather than assumed:
 *
 *   http_req_duration === http_req_sending + http_req_waiting + http_req_receiving   (exact)
 *
 *   http_req_blocked is *not* part of http_req_duration. It is time spent before the request went
 *   out — DNS, and waiting for a free connection slot. On a run against an https target the first
 *   request measured blocked=786ms against duration=243ms; every later request on the reused
 *   connection measured blocked=0.
 *
 *   http_req_connecting and http_req_tls_handshaking are named *parts of* blocked (the remainder is
 *   DNS), so they explain it rather than adding to it. Counting them as their own slices of the
 *   total would double-count.
 *
 * The consequence worth surfacing: the p95 threshold a run passes or fails on is measured against
 * http_req_duration, so time spent acquiring connections is invisible to it. A run can pass its
 * SLO while callers wait seconds.
 */

// Metric name -> the field it accumulates into. Also the set of phase metrics the stream filter
// has to admit, so the two can't drift.
const PHASE_FIELD_BY_METRIC = {
  http_req_blocked: 'blockedMs',
  http_req_connecting: 'connectingMs',
  http_req_tls_handshaking: 'tlsMs',
  http_req_sending: 'sendingMs',
  http_req_waiting: 'waitingMs',
  http_req_receiving: 'receivingMs'
};

const PHASE_FIELDS = Object.values(PHASE_FIELD_BY_METRIC);

/**
 * The slices that together make up one request's total time, in the order they happen.
 *
 * `connectingMs` and `tlsMs` are deliberately absent: they are inside `blockedMs`.
 */
const PHASE_SEGMENTS = [
  { field: 'blockedMs', label: 'Connection', hint: 'DNS and waiting for a free connection — not counted in p95' },
  { field: 'sendingMs', label: 'Sending', hint: 'Writing the request' },
  { field: 'waitingMs', label: 'Server', hint: 'Time to first byte — the target\'s own processing' },
  { field: 'receivingMs', label: 'Receiving', hint: 'Reading the response body' }
];

// Counted per phase rather than once for the request: a phase k6 never reported must not be
// averaged over requests it never described.
const createPhaseStats = () => {
  const stats = {};
  for (const field of PHASE_FIELDS) stats[field] = { count: 0, sumMs: 0, maxMs: 0 };
  return stats;
};

/** Folds one streamed point in, if it is a phase metric. Safe to call on an Immer draft. */
const recordPhasePoint = (phaseStats, point) => {
  const field = PHASE_FIELD_BY_METRIC[point?.metric];
  if (!field || !Number.isFinite(point.value)) return;

  const phase = phaseStats[field];
  phase.count += 1;
  phase.sumMs += point.value;
  if (point.value > phase.maxMs) phase.maxMs = point.value;
};

const mergePhaseStats = (phaseStatsList) => {
  const merged = createPhaseStats();
  for (const phaseStats of phaseStatsList) {
    if (!phaseStats) continue;
    for (const field of PHASE_FIELDS) {
      const phase = phaseStats[field];
      if (!phase) continue;
      merged[field].count += phase.count;
      merged[field].sumMs += phase.sumMs;
      merged[field].maxMs = Math.max(merged[field].maxMs, phase.maxMs);
    }
  }
  return merged;
};

/**
 * Mean milliseconds per phase.
 *
 * Means specifically, not percentiles: percentiles are not additive, so a p95-per-phase list would
 * not sum to the p95 it appears to explain. Means do sum exactly, which is what makes a breakdown
 * of a total honest.
 */
const phaseMeans = (phaseStats) => {
  const means = {};
  for (const field of PHASE_FIELDS) {
    const phase = phaseStats?.[field];
    means[field] = phase?.count ? phase.sumMs / phase.count : 0;
  }
  return means;
};

/**
 * The breakdown as it is read: each slice with its share of the total, plus the two figures that
 * explain the connection slice.
 *
 * Takes the means rather than the accumulator so it can be derived from a run summary — which is
 * what both the panel and `bru perf` hold, and what run history persists. Returns null when there
 * is no time to apportion, so a caller renders nothing rather than four zeroes.
 */
const phaseBreakdown = (means) => {
  if (!means) return null;

  const totalMeanMs = PHASE_SEGMENTS.reduce((sum, segment) => sum + (means[segment.field] || 0), 0);
  if (totalMeanMs <= 0) return null;

  return {
    totalMeanMs,
    // What the p95 threshold actually covers, so the gap between this and the total is legible.
    requestMeanMs: totalMeanMs - (means.blockedMs || 0),
    connectingMeanMs: means.connectingMs || 0,
    tlsMeanMs: means.tlsMs || 0,
    segments: PHASE_SEGMENTS.map((segment) => ({
      field: segment.field,
      label: segment.label,
      hint: segment.hint,
      meanMs: means[segment.field] || 0,
      share: (means[segment.field] || 0) / totalMeanMs
    }))
  };
};

module.exports = {
  PHASE_FIELD_BY_METRIC,
  PHASE_FIELDS,
  PHASE_SEGMENTS,
  createPhaseStats,
  recordPhasePoint,
  mergePhaseStats,
  phaseMeans,
  phaseBreakdown
};
