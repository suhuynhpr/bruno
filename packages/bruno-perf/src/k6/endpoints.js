const { hasAssertions } = require('./assertions');

/**
 * Endpoint identity, and the per-endpoint limits declared against it.
 *
 * One module because the two must agree: the tag the script writes is the key the threshold selects
 * on, and is also the key the results layer groups by. Derived twice, they drift and a limit is
 * enforced against an endpoint the panel reports under a different name.
 */

/**
 * Characters that terminate a tag expression inside a threshold selector such as
 * `http_req_duration{name:Get users}`. A request name containing one makes k6 reject the *whole*
 * options object — "metric tag expression is malformed" — so the run never starts at all, rather
 * than that one threshold being skipped. Replaced at the single point the tag is produced, which
 * keeps the tag and the threshold key that selects it identical by construction. Spaces and colons
 * are safe and left alone.
 */
const TAG_STRUCTURAL_CHARS = /[{},]/g;

/**
 * The value of k6's `name` tag for a step, which is what every per-endpoint number is grouped by.
 *
 * k6 defaults this tag to the request URL. That makes the grouping useless the moment a URL carries
 * an id or a data-file column: each iteration produces a distinct "endpoint", so a failure
 * breakdown lists URL variants with a count of 1 each instead of naming the endpoint that failed
 * 300 times. Tagging with the step's own name keeps the cardinality at one per step, which is the
 * granularity a reader is asking about.
 */
const nameTagFor = (step, stepIndex) => {
  // A step carries the request's name under `itemName` while it is being authored and under `name`
  // once resolved for a run. Both name the same request, and endpoint identity must not depend on
  // which of the two shapes the caller happens to hold — the panel reads the authored flows to show
  // what a limit applies to, while the script is built from the resolved ones.
  const declared = step?.name || step?.itemName || '';
  const name = String(declared).replace(TAG_STRUCTURAL_CHARS, ' ').replace(/\s+/g, ' ').trim();
  return name || `step ${stepIndex + 1}`;
};

const strictest = (current, candidate) => (current === undefined ? candidate : Math.min(current, candidate));

/**
 * The limits declared across a set of flows, keyed by endpoint.
 *
 * Limits are declared on a step but aggregated by name tag, because the tag *is* the endpoint
 * identity: the same request used by two flows is one endpoint, and k6 would otherwise be handed the
 * same selector twice. Where two steps disagree, the strictest limit wins — the alternative is
 * letting the order flows happen to be listed in decide what the run enforces.
 */
const endpointLimits = (flows) => {
  const limits = {};

  for (const flow of flows || []) {
    (flow.steps || []).forEach((step, stepIndex) => {
      const declared = step.thresholds;
      if (!declared) return;

      const name = nameTagFor(step, stepIndex);
      if (!limits[name]) limits[name] = {};

      const p95Ms = Number(declared.p95Ms);
      if (Number.isFinite(p95Ms) && p95Ms > 0) limits[name].p95Ms = strictest(limits[name].p95Ms, p95Ms);

      const maxErrorRate = Number(declared.maxErrorRate);
      if (Number.isFinite(maxErrorRate) && maxErrorRate >= 0) {
        limits[name].maxErrorRate = strictest(limits[name].maxErrorRate, maxErrorRate);
      }
    });
  }

  return limits;
};

/** The endpoints carrying at least one declared assertion, by name tag. */
const endpointsWithAssertions = (flows) => {
  const names = new Set();

  for (const flow of flows || []) {
    (flow.steps || []).forEach((step, stepIndex) => {
      if (hasAssertions(step)) names.add(nameTagFor(step, stepIndex));
    });
  }

  return names;
};

/**
 * The share of an endpoint's checks that must pass.
 *
 * An assertion failing is a request not working, so it is held to the same error budget the run
 * already declares rather than to a second number the user has to keep in step with the first — and
 * to this endpoint's own budget when it declared one, since that is the stricter promise it made.
 *
 * A budget of zero has to be written `rate>=1`: `rate>1` is unsatisfiable, so the run would fail with
 * every single check passing.
 */
const checksThresholdFor = (budget) => (budget > 0 ? `rate>${1 - budget}` : 'rate>=1');

/**
 * The per-endpoint limits as k6 threshold entries, ready to merge into `options.thresholds`.
 *
 * The `checks` entry is only emitted for an endpoint that declares an assertion. Every step emits the
 * built-in 5xx check, so thresholding `checks` unconditionally would change the verdict of every test
 * that already exists — declaring an assertion is what opts an endpoint into having its checks
 * enforced.
 */
const endpointThresholdEntries = (flows, { maxErrorRate } = {}) => {
  const entries = {};
  const limitsByEndpoint = endpointLimits(flows);

  for (const [name, limits] of Object.entries(limitsByEndpoint)) {
    if (limits.p95Ms !== undefined) entries[`http_req_duration{name:${name}}`] = [`p(95)<${limits.p95Ms}`];
    if (limits.maxErrorRate !== undefined) entries[`http_req_failed{name:${name}}`] = [`rate<${limits.maxErrorRate}`];
  }

  for (const name of endpointsWithAssertions(flows)) {
    const budget = limitsByEndpoint[name]?.maxErrorRate ?? maxErrorRate;
    if (!Number.isFinite(budget)) continue;
    entries[`checks{name:${name}}`] = [checksThresholdFor(budget)];
  }

  return entries;
};

module.exports = { nameTagFor, endpointLimits, endpointsWithAssertions, endpointThresholdEntries };
