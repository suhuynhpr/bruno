const { toJsLiteral } = require('./segments');

/**
 * Per-step assertions: what a response has to say for the run to be considered correct.
 *
 * A load test that only measures latency and k6's own `http_req_failed` answers "was it fast" and
 * "did it return a 2xx", which is not the same question as "did it work". A gateway answering `200
 * {"error":"rate limited"}` to every call passes both, and the run reads as a clean pass at full
 * throughput. These assertions are the missing half — and because they compile to k6 `check()`s they
 * cost nothing per request beyond the predicate itself.
 *
 * They are emitted as checks rather than evaluated here on purpose: k6 already counts check
 * outcomes as a `checks` rate it can threshold, so a failing assertion can fail the run through the
 * same mechanism a breached latency limit does, and the verdict stays k6's.
 */

/**
 * The check every step emits whether or not it declares anything, kept from before assertions
 * existed. Included in the duplicate-name check below so a declared assertion cannot silently shadow
 * it — two identical keys in one check() object literal means the later wins and the earlier is
 * never evaluated.
 */
const BUILTIN_CHECKS = {
  // `r.status > 0` is load-bearing. k6 reports a request that never got a response — DNS failure, TLS
  // error, connection refused, a malformed URL — with `status: 0`, and `0 < 500` alone is true, so the
  // check passed on runs where nothing reached the target at all. That reads as a green test in a CI
  // report for a run that failed completely, and it disagreed with `http_req_failed`, which counts those
  // same requests as failures.
  http: { name: 'a response arrived and was not a 5xx', predicate: '(r) => r.status > 0 && r.status < 500' },
  ws: { name: 'ws connected', predicate: '(r) => r && r.status === 101' }
};

const ASSERTION_KINDS = ['status', 'body', 'duration'];
const BODY_OPERATORS = ['equals', 'contains', 'exists'];
const DEFAULT_BODY_OPERATOR = 'exists';

// A WebSocket step has a handshake status but no response body and no `timings` — k6's ws Response is
// a different shape from an http one. Rather than quietly evaluating those two against undefined,
// they are refused for ws steps and the editor only offers what applies.
const KINDS_BY_STEP_KIND = { http: ASSERTION_KINDS, ws: ['status'] };

const MIN_STATUS = 100;
const MAX_STATUS = 599;

const bodyOperatorOf = (assertion) => assertion.operator || DEFAULT_BODY_OPERATOR;

/**
 * The check's name, which is both what the reader sees in the results table and the value k6 puts in
 * the point's `check` tag — so it has to describe the assertion precisely enough that two assertions
 * on one step never produce the same line.
 */
const assertionCheckName = (assertion) => {
  if (assertion.kind === 'status') return `status is ${assertion.expected}`;
  if (assertion.kind === 'duration') return `under ${assertion.maxMs} ms`;

  const operator = bodyOperatorOf(assertion);
  if (operator === 'exists') return `${assertion.path} exists`;
  if (operator === 'contains') return `${assertion.path} contains '${assertion.value}'`;
  return `${assertion.path} is '${assertion.value}'`;
};

/**
 * The predicate source for one assertion.
 *
 * Body values compare as strings — the editor's input is text, and `r.json()` returns real JSON
 * types, so `String(...)` is what makes "true" match a boolean and "5" match a number instead of
 * failing on a type the user never chose. `!= null` covers both undefined (no such path) and an
 * explicit null in one read of the body, rather than parsing it twice per request.
 *
 * Verified against k6 v2.2.0: `res.json(selector)` on a body that isn't JSON returns undefined
 * rather than throwing, so a wrong path or an HTML error page reports as a failed assertion.
 *
 * A *missing* body is different, and it is the case that matters most: when a request never got a
 * response k6 leaves `body` null, and `r.json()` then throws
 * "the body is null so we can't transform it to JSON". Verified against k6 v2.2.0 with the target
 * stopped — check() does not contain that throw. It surfaces as `GoError … hint="script exception"`
 * and the iteration is abandoned, so precisely when an endpoint goes down, a body assertion on it
 * stops reporting instead of reporting a failure. Every body predicate therefore tests for a body
 * before reading one; the guard is what makes the assertion answer "no" rather than blow up.
 */
const assertionPredicate = (assertion) => {
  if (assertion.kind === 'status') return `(r) => r.status === ${Number(assertion.expected)}`;
  // Same reasoning: a response that never arrived carries no timings object to read a duration from.
  if (assertion.kind === 'duration') return `(r) => !!r.timings && r.timings.duration < ${Number(assertion.maxMs)}`;

  const path = toJsLiteral(assertion.path);
  const operator = bodyOperatorOf(assertion);
  const hasBody = 'r.body != null';
  if (operator === 'exists') return `(r) => ${hasBody} && r.json(${path}) != null`;
  if (operator === 'contains') return `(r) => ${hasBody} && String(r.json(${path})).includes(${toJsLiteral(String(assertion.value))})`;
  return `(r) => ${hasBody} && String(r.json(${path})) === ${toJsLiteral(String(assertion.value))}`;
};

const validateAssertion = (assertion, { stepName, stepKind }) => {
  const where = `on step "${stepName}"`;

  if (!ASSERTION_KINDS.includes(assertion.kind)) {
    throw new Error(`Unknown assertion type "${assertion.kind}" ${where}. Supported: ${ASSERTION_KINDS.join(', ')}.`);
  }

  const allowed = KINDS_BY_STEP_KIND[stepKind === 'ws' ? 'ws' : 'http'];
  if (!allowed.includes(assertion.kind)) {
    throw new Error(
      `A WebSocket step has no response body and no timings, so the "${assertion.kind}" assertion ${where} cannot be checked. Only ${allowed.join(', ')} applies to a WebSocket step.`
    );
  }

  if (assertion.kind === 'status') {
    const expected = Number(assertion.expected);
    if (!Number.isInteger(expected) || expected < MIN_STATUS || expected > MAX_STATUS) {
      throw new Error(`The status assertion ${where} expects "${assertion.expected}", which is not an HTTP status code (${MIN_STATUS}–${MAX_STATUS}).`);
    }
    return;
  }

  if (assertion.kind === 'duration') {
    const maxMs = Number(assertion.maxMs);
    if (!Number.isFinite(maxMs) || maxMs <= 0) {
      throw new Error(`The duration assertion ${where} needs a limit in milliseconds greater than 0.`);
    }
    return;
  }

  if (!String(assertion.path || '').trim()) {
    throw new Error(`The body assertion ${where} needs a property path, such as "data.token".`);
  }
  const operator = bodyOperatorOf(assertion);
  if (!BODY_OPERATORS.includes(operator)) {
    throw new Error(`Unknown comparison "${operator}" ${where}. Supported: ${BODY_OPERATORS.join(', ')}.`);
  }
  if (operator !== 'exists' && !String(assertion.value ?? '').trim()) {
    throw new Error(`The body assertion on "${assertion.path}" ${where} needs a value to compare against.`);
  }
};

/**
 * Every check one step emits, as `'name': predicate` source lines — the built-in net first, then the
 * step's own assertions in the order they were declared.
 */
const checkEntriesForStep = (step, stepIndex) => {
  const stepName = step?.name || step?.itemName || `step ${stepIndex + 1}`;
  const builtin = BUILTIN_CHECKS[step?.kind === 'ws' ? 'ws' : 'http'];
  const names = new Set([builtin.name]);
  const entries = [`${toJsLiteral(builtin.name)}: ${builtin.predicate}`];

  for (const assertion of step?.assertions || []) {
    validateAssertion(assertion, { stepName, stepKind: step.kind });

    const name = assertionCheckName(assertion);
    // Two assertions that read identically would collapse into one object key, so the second would
    // never run while still appearing in the editor as though it did.
    if (names.has(name)) {
      throw new Error(`Step "${stepName}" declares the assertion "${name}" twice — remove the duplicate.`);
    }
    names.add(name);
    entries.push(`${toJsLiteral(name)}: ${assertionPredicate(assertion)}`);
  }

  return entries;
};

const hasAssertions = (step) => Boolean(step?.assertions?.length);

module.exports = {
  ASSERTION_KINDS,
  BODY_OPERATORS,
  DEFAULT_BODY_OPERATOR,
  BUILTIN_CHECKS,
  KINDS_BY_STEP_KIND,
  assertionCheckName,
  assertionPredicate,
  validateAssertion,
  checkEntriesForStep,
  hasAssertions
};
