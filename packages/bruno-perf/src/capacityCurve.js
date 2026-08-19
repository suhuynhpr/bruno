const { isComparableTo } = require('./runRecord');

/**
 * The capacity curve: how latency and errors grew as the load level did, read off run history.
 *
 * A single run says what happened at one load level; finding the level a system saturates at means
 * lining up the runs that stepped through 10 → 50 → 100 users. History already holds everything
 * needed — the load shape and the summary — so the curve costs nothing to keep and survives
 * restarts, unlike the streamed metrics.
 */

const loadLevelOf = (run) =>
  run.config?.loadModel === 'rate' ? Number(run.config?.targetRate) : Number(run.config?.vus);

/**
 * One point per load level, from the runs comparable to the newest one.
 *
 * Newest first in, ascending by level out. Where several runs share a level, the most recent wins —
 * the curve should describe the system as it is now, not average this week's deploy with last
 * week's. Runs against a different environment or host are excluded the same way the history
 * table's comparison column excludes them: a curve mixing two systems answers for neither.
 */
const capacityCurvePoints = (runs = []) => {
  const anchor = runs[0];
  if (!anchor) return [];

  const anchorModel = anchor.config?.loadModel || 'vus';
  const byLevel = new Map();

  for (const run of runs) {
    if (run.verdict === 'cancelled' || run.verdict === 'error') continue;
    if (!run.summary?.requestCount) continue;
    if ((run.config?.loadModel || 'vus') !== anchorModel) continue;
    if (!isComparableTo(anchor, run)) continue;

    const level = loadLevelOf(run);
    if (!Number.isFinite(level) || level <= 0) continue;
    if (byLevel.has(level)) continue;

    byLevel.set(level, {
      level,
      p95Ms: run.summary.p95Ms,
      errorRate: run.summary.errorRate,
      verdict: run.verdict,
      runUid: run.runUid,
      startedAt: run.startedAt
    });
  }

  return [...byLevel.values()].sort((a, b) => a.level - b.level);
};

module.exports = { capacityCurvePoints, loadLevelOf };
