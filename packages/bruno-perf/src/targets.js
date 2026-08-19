/**
 * The hosts a run actually reached.
 *
 * The environment's name is not proof of what was tested: two collections can both call their
 * environment "default", a request can carry a hardcoded URL that no environment touches, and a run
 * with no environment selected has no name at all. The host is the ground truth, and it is the field
 * that decides whether two runs in the history table measured the same system.
 */

/**
 * Derived from the leading *static* part of a step's URL. A URL is a list of segments by the time it
 * reaches here — literals interleaved with values only known at runtime — so the scan stops at the
 * first non-literal: everything after it is unknown, and guessing a host from a partial URL would put
 * a wrong one in the history record.
 *
 * A URL beginning with a runtime value contributes nothing rather than something approximate. That is
 * the honest answer, and `isComparableTo` treats two runs with no known targets as comparable, which
 * is the behaviour a test built entirely on captured values had before targets were recorded at all.
 */
const hostOf = (urlSegments) => {
  const leading = [];
  for (const segment of urlSegments || []) {
    if (!segment || !('literal' in segment)) break;
    leading.push(segment.literal);
  }

  const staticPrefix = leading.join('');
  if (!staticPrefix) return null;

  try {
    return new URL(staticPrefix).host || null;
  } catch {
    // Not absolute yet — the prefix stopped before the authority, so the host is genuinely unknown.
    return null;
  }
};

/** Every host the given steps point at, deduplicated and sorted so two runs compare as sets. */
const targetHostsOf = (steps) => {
  const hosts = new Set();

  for (const step of steps || []) {
    const host = hostOf(step?.urlSegments);
    if (host) hosts.add(host);
  }

  return [...hosts].sort();
};

module.exports = { targetHostsOf, hostOf };
