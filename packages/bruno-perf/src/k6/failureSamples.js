const { toJsLiteral } = require('./segments');
const { nameTagFor } = require('./endpoints');
const { assertionPredicate, assertionCheckName, BUILTIN_CHECKS } = require('./assertions');
const { redactSecrets, redactHeaderValue, readMarkedPayload, MAX_SAMPLE_BODY_CHARS } = require('./samples');

/**
 * The response that made an assertion fail, captured at the moment it failed.
 *
 * The assertion table can say an endpoint answered wrongly 3 times out of 546 and nothing more, because
 * a k6 check contributes a `checks` Rate point carrying a pass/fail value and tags — never the payload
 * that failed it. The recorded sample from `samples.js` cannot fill the gap either: it is taken on each
 * scenario's *first* iteration, so it is a representative response, and a failure at 0.5% is by
 * definition not the representative one. The only place the failing body exists is inside the iteration
 * that produced it, so that is where it has to be read.
 */

// Its own marker: a failure travels on a different channel from the representative sample, and the
// host must not have to guess which kind of payload a line holds.
const FAILURE_MARKER = '__BRUNO_FAILURE__';

/**
 * How many failures one virtual user reports over the whole run.
 *
 * k6 gives each VU its own module instance, so this budget is per VU and there is no shared counter to
 * cap the run as a whole — VUs cannot see each other's state. That is the constraint this number is
 * chosen against: at 200 VUs the stream is bounded to 600 lines even if every single request fails,
 * while a failure rate low enough to be puzzling still produces plenty to look at. The host keeps only
 * the first few per endpoint anyway, so a higher budget here would buy nothing but noise.
 */
const FAILURES_PER_VU = 3;

const FAILURE_BUDGET_VAR = '__failureBudget';
const FAILED_NAMES_FN = '__failedCheckNames';

/**
 * The script-level helpers a failure capture calls.
 *
 * `__failedCheckNames` re-evaluates the same predicates to find which ones failed, because `check()`
 * returns a single boolean for the whole set — a step asserting three things reports only that one of
 * them broke. Each predicate runs inside its own try/catch: `check()` swallows a throwing predicate and
 * counts it as a failure, so reading the names has to do the same or a `res.json()` on an HTML error
 * page would abort the iteration instead of reporting itself.
 */
const failureHelperLines = () => [
  `let ${FAILURE_BUDGET_VAR} = ${FAILURES_PER_VU};`,
  `function ${FAILED_NAMES_FN}(response, assertions) {`,
  `  const failed = [];`,
  `  for (const assertion of assertions) {`,
  `    let ok = false;`,
  `    try { ok = Boolean(assertion.fn(response)); } catch (e) { ok = false; }`,
  `    if (!ok) failed.push(assertion.name);`,
  `  }`,
  `  return failed;`,
  `}`
];

/** The name of the module-level assertion array for a step. */
const failureChecksVar = (ownerIndex, stepIndex) => `__checks_${ownerIndex}_${stepIndex}`;

/**
 * `[{ name, fn }]` for a step, declared once at module scope rather than per iteration.
 *
 * The predicates are the same source text the `check()` call uses, generated from the same assertion
 * list, so the two cannot describe different rules. Kept out of the iteration body deliberately: the
 * check call itself stays byte-for-byte what it was, so adding failure capture costs a request nothing
 * on the passing path.
 */
const failureChecksDeclaration = (step, stepIndex, ownerIndex) => {
  const builtin = BUILTIN_CHECKS[step?.kind === 'ws' ? 'ws' : 'http'];
  const entries = [`{ name: ${toJsLiteral(builtin.name)}, fn: ${builtin.predicate} }`];

  for (const assertion of step?.assertions || []) {
    entries.push(`{ name: ${toJsLiteral(assertionCheckName(assertion))}, fn: ${assertionPredicate(assertion)} }`);
  }

  return `const ${failureChecksVar(ownerIndex, stepIndex)} = [${entries.join(', ')}];`;
};

/**
 * The lines that report a failing response.
 *
 * Guarded on `check()`'s own return value, so the capture runs only on the path that already went
 * wrong, and on the per-VU budget, so a total outage cannot turn the diagnostic into the load.
 */
const buildFailureCaptureLines = (step, stepIndex, ownerIndex, responseVar, checkResultVar) => {
  const name = toJsLiteral(nameTagFor(step, stepIndex));
  const checksVar = failureChecksVar(ownerIndex, stepIndex);
  const limit = MAX_SAMPLE_BODY_CHARS;

  // Read through a local alias rather than the response variable: a ws handshake that never connected
  // hands `check()` a null — which is why the builtin ws predicate is written `(r) => r && ...` — and a
  // property read on it here would throw and abort the iteration on the very path being diagnosed.
  const alias = `__failed_${stepIndex}`;

  return [
    `  if (!${checkResultVar} && ${FAILURE_BUDGET_VAR} > 0) {`,
    `    ${FAILURE_BUDGET_VAR}--;`,
    `    const ${alias} = ${responseVar} || {};`,
    `    console.log(${toJsLiteral(FAILURE_MARKER)} + JSON.stringify({`,
    `      name: ${name},`,
    `      failedChecks: ${FAILED_NAMES_FN}(${responseVar}, ${checksVar}),`,
    `      method: ${alias}.request ? ${alias}.request.method : null,`,
    `      url: ${alias}.request ? ${alias}.request.url : null,`,
    `      requestBody: ${alias}.request ? String(${alias}.request.body || '').slice(0, ${limit}) : null,`,
    `      status: ${alias}.status === undefined ? null : ${alias}.status,`,
    // k6 reports a request that never got a response with status 0 and the reason in `error`, so
    // without this a connection reset would show as an empty failure with nothing to read.
    `      error: ${alias}.error || null,`,
    `      durationMs: ${alias}.timings ? ${alias}.timings.duration : null,`,
    `      responseHeaders: ${alias}.headers || {},`,
    `      responseBody: String(${alias}.body || '').slice(0, ${limit})`,
    `    }));`,
    `  }`
  ];
};

/**
 * A failure read back off the stderr stream, or null for any other line.
 *
 * Redacted here rather than at render, for the same reason the representative sample is: the payload
 * travels through IPC and into the store, so redacting on display would leave a credential in both.
 */
const parseFailureLine = (line) => {
  const parsed = readMarkedPayload(line, FAILURE_MARKER);
  if (!parsed?.name) return null;

  return {
    name: parsed.name,
    failedChecks: Array.isArray(parsed.failedChecks) ? parsed.failedChecks.filter((c) => typeof c === 'string') : [],
    method: parsed.method || null,
    url: redactSecrets(parsed.url) || null,
    requestBody: redactSecrets(parsed.requestBody) || null,
    status: Number.isFinite(parsed.status) ? parsed.status : null,
    error: parsed.error ? redactSecrets(String(parsed.error)) : null,
    durationMs: Number.isFinite(parsed.durationMs) ? parsed.durationMs : null,
    responseHeaders: Object.fromEntries(
      Object.entries(parsed.responseHeaders || {}).map(([key, value]) => [key, redactHeaderValue(key, value)])
    ),
    responseBody: redactSecrets(parsed.responseBody) || null
  };
};

module.exports = {
  FAILURE_MARKER,
  FAILURES_PER_VU,
  failureHelperLines,
  failureChecksDeclaration,
  buildFailureCaptureLines,
  parseFailureLine
};
