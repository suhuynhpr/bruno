/**
 * k6 exits 0 when every iteration threw before issuing its first request — an unresolved
 * `{{variable}}` left in a URL by an unselected environment is the usual cause. Without treating
 * that as a failure, a run that never reached the server records a clean pass, and `bru perf`
 * exits green in CI on zero traffic.
 */
const NO_REQUESTS_ERROR
  = 'The run finished without sending a request. Check that every {{variable}} in the requests resolves — an unselected environment leaves them unresolved in the URL.';

/**
 * A finished run, reduced to what is worth keeping after the raw metric stream is gone. The
 * streamed points are capped and discarded on the next run, so this summary is the only thing
 * that can answer "did this get slower than last week?".
 */
const buildRunRecord = ({
  runUid,
  startedAt,
  finishedAt,
  config,
  summary,
  thresholdsFailed,
  cancelled,
  error,
  context,
  endpoints,
  failures,
  failureTimeline
}) => ({
  runUid,
  startedAt,
  finishedAt,
  durationMs: finishedAt - startedAt,
  verdict: cancelled ? 'cancelled' : error ? 'error' : thresholdsFailed ? 'failed' : 'passed',
  error: error || null,
  // The per-endpoint readings, failure reasons, and per-second failure buckets — the evidence a
  // report needs to say *which* endpoint saturated and *when*, not just that the run failed. All
  // three are bounded aggregates, so history stays small; older records simply lack them.
  endpoints: endpoints || null,
  failures: failures || null,
  failureTimeline: failureTimeline || null,
  // Only the load-shaping fields — enough to tell whether two runs are comparable at all, without
  // copying request bodies or a data-file path into history.
  config: {
    loadModel: config.loadModel,
    vus: config.vus,
    targetRate: config.targetRate,
    durationSeconds: config.durationSeconds,
    stageMode: config.stageMode,
    thresholds: config.thresholds
  },
  // What was tested, as distinct from how hard. Without it two runs against different environments
  // are indistinguishable in the history table, so a "42% slower" reading between them is a
  // comparison of two different systems presented as a regression in one.
  context: context || null,
  summary
});

const sameTargets = (a = [], b = []) => a.length === b.length && a.every((host, index) => host === b[index]);

/**
 * Whether two runs measured the same thing closely enough for the difference between them to mean
 * anything.
 *
 * The commit deliberately does not count: comparing runs across commits is the whole point of keeping
 * history. The environment and the hosts actually reached do count — those are what make one run a
 * measurement of a different system rather than a later measurement of the same one.
 *
 * Records written before a context was kept compare as before: refusing every comparison against them
 * would silently empty the history table's most useful column on upgrade.
 */
const isComparableTo = (current, reference) => {
  if (!current || !reference) return false;
  if (!current.context || !reference.context) return true;

  return (
    (current.context.environmentName || null) === (reference.context.environmentName || null)
    && sameTargets(current.context.targets, reference.context.targets)
  );
};

/**
 * Signed change between two runs, as a fraction. Positive means the metric went up, which is a
 * regression for every metric recorded here (all are latency, error, or count "lower is better").
 * Returns null when there is nothing to compare against or the reference is zero.
 *
 * `reference` is whichever run the reader is measuring against — the one before it, or a pinned
 * baseline. The comparison is the same either way; only which run is chosen differs, and a baseline is
 * chosen precisely because comparing each run to the one before it hides a drift that accumulates a few
 * percent at a time.
 *
 * Also null when the two runs did not measure the same thing — the check lives here rather than at the
 * call site so there is no way to obtain a delta that spans two environments.
 */
const compareRuns = (current, reference, metric) => {
  if (!isComparableTo(current, reference)) return null;

  const now = current?.summary?.[metric];
  const before = reference?.summary?.[metric];
  if (!Number.isFinite(now) || !Number.isFinite(before) || before === 0) return null;
  return (now - before) / before;
};

module.exports = { buildRunRecord, compareRuns, isComparableTo, NO_REQUESTS_ERROR };
