/**
 * How each declared assertion fared, per endpoint.
 *
 * k6 reports check outcomes as one `checks` rate, which collapses "every assertion passed" and "one
 * assertion failed on one endpoint while the rest passed" into the same number. The tags are what
 * separate them: each point carries the check's own name and — because the generated script passes
 * the endpoint tag to `check()` explicitly — the endpoint it was asserted against.
 *
 * Counts are accumulated rather than sampled, for the same reason the duration histogram is: an
 * assertion that fails 4 times in 40,000 requests is exactly the finding a capped buffer loses.
 */
const createCheckStats = () => ({});

/** Folds one streamed `checks` point in. Safe to call on an Immer draft, and ignores other metrics. */
const recordCheckPoint = (byEndpoint, point) => {
  if (point?.metric !== 'checks' || !Number.isFinite(point.value)) return;

  const check = point.tags?.check;
  if (!check) return;
  const endpoint = point.tags?.name || '';

  if (!byEndpoint[endpoint]) byEndpoint[endpoint] = {};
  if (!byEndpoint[endpoint][check]) byEndpoint[endpoint][check] = { passed: 0, failed: 0 };

  // k6 emits a Rate point per evaluation: 1 for a pass, 0 for a fail.
  if (point.value === 1) byEndpoint[endpoint][check].passed += 1;
  else byEndpoint[endpoint][check].failed += 1;
};

const mergeCheckStats = (byEndpointList) => {
  const merged = createCheckStats();

  for (const byEndpoint of byEndpointList) {
    for (const [endpoint, byCheck] of Object.entries(byEndpoint || {})) {
      if (!merged[endpoint]) merged[endpoint] = {};
      for (const [check, counts] of Object.entries(byCheck)) {
        if (!merged[endpoint][check]) merged[endpoint][check] = { passed: 0, failed: 0 };
        merged[endpoint][check].passed += counts.passed;
        merged[endpoint][check].failed += counts.failed;
      }
    }
  }

  return merged;
};

/**
 * One row per assertion, failures first.
 *
 * Sorted by failure count rather than pass rate: an assertion that failed 2,000 times out of 100,000
 * is a bigger finding than one that failed twice out of three, and the reader is looking for what
 * broke most, not what broke most often proportionally.
 */
const checkSummaries = (byEndpoint) =>
  Object.entries(byEndpoint || {})
    .flatMap(([endpoint, byCheck]) =>
      Object.entries(byCheck).map(([check, { passed, failed }]) => {
        const total = passed + failed;
        return { endpoint, check, passed, failed, total, passRate: total ? passed / total : 0 };
      })
    )
    .sort((a, b) => b.failed - a.failed || a.passRate - b.passRate || a.endpoint.localeCompare(b.endpoint));

module.exports = { createCheckStats, recordCheckPoint, mergeCheckStats, checkSummaries };
