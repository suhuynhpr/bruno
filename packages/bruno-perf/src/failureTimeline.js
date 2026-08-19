/**
 * Failure counts bucketed by second, keyed by reason label.
 *
 * The failure accumulator answers "how many, where"; this answers "when". Under load, gateway
 * errors arrive in bursts as queues overflow — a run can report 2% errors overall while every one
 * of them landed in the same ten seconds. Bucketing keeps the memory bounded the same way the
 * accumulator does: one entry per second per distinct reason, regardless of request volume.
 */

const createFailureTimeline = () => ({ bySecond: {} });

const failureTimelineLabel = (tags = {}) => (tags.status ? `HTTP ${tags.status}` : 'network error');

/** Folds one streamed metric point in. Safe to call on an Immer draft. */
const recordFailureTimelinePoint = (timeline, point) => {
  if (point?.metric !== 'http_req_failed' || point.value !== 1) return;
  const timeMs = Date.parse(point.time);
  if (!Number.isFinite(timeMs)) return;

  const second = Math.floor(timeMs / 1000);
  const label = failureTimelineLabel(point.tags);
  const bucket = timeline.bySecond[second] || (timeline.bySecond[second] = {});
  bucket[label] = (bucket[label] || 0) + 1;
};

/**
 * The buckets as a dense per-second series, ready to chart.
 *
 * Dense on purpose: the quiet seconds between bursts are the information — a sparse series drawn
 * as adjacent bars would show one continuous block of failures where the run actually recovered
 * in between. `startMs` anchors second zero to the run's start so the x-axis reads as "seconds
 * into the run" rather than starting at the first failure.
 */
const failureTimelineSeries = (timeline, { startMs = null } = {}) => {
  const seconds = Object.keys(timeline?.bySecond || {}).map(Number);
  if (!seconds.length) return { rows: [], labels: [] };

  const firstSecond = startMs !== null && Number.isFinite(startMs) ? Math.floor(startMs / 1000) : Math.min(...seconds);
  const lastSecond = Math.max(...seconds);

  const totals = {};
  for (const bucket of Object.values(timeline.bySecond)) {
    for (const [label, count] of Object.entries(bucket)) {
      totals[label] = (totals[label] || 0) + count;
    }
  }
  const labels = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);

  const rows = [];
  for (let second = firstSecond; second <= lastSecond; second++) {
    rows.push({ offsetSeconds: second - firstSecond, counts: timeline.bySecond[second] || {} });
  }

  return { rows, labels };
};

module.exports = { createFailureTimeline, recordFailureTimelinePoint, failureTimelineSeries };
