const { toJsLiteral } = require('./segments');
const { nameTagFor } = require('./endpoints');

/**
 * One recorded request/response per endpoint, so a reader can see what the run actually sent and got
 * back.
 *
 * k6's metric stream carries no payloads at all — a Point has a time, a value and tags (name, method,
 * status, url, error, …) and nothing else. So the readings alone cannot answer "is this endpoint
 * returning what I think it is", which is the question that decides whether a p95 describes real work
 * or an error path the run mistook for success. The script therefore emits the sample itself.
 *
 * Emitted through `console.log`, which k6 writes to stderr — the stream both hosts already forward for
 * k6's own diagnostics, so no new plumbing is needed to carry it.
 */

// Prefixed rather than sniffed by shape: k6 and the target's own logging share this stream, and a line
// that merely looks like JSON must not be mistaken for a sample.
const SAMPLE_MARKER = '__BRUNO_SAMPLE__';

/**
 * Enough of a payload to tell what an endpoint is doing, and not enough to hold a run's worth of data
 * in memory. A JSON error envelope or a first page of results fits comfortably.
 */
const MAX_SAMPLE_BODY_CHARS = 4000;

/**
 * Patterns redacted from anything captured.
 *
 * Not defensive decoration — verified against a live run: a bearer token reached the sample through the
 * *response body*, because the endpoint echoed the request headers back. Debug endpoints, `/whoami`
 * routes and error messages that quote the request all do this, so no amount of care about what is
 * captured on the request side keeps a credential out of the response side. Redaction has to happen on
 * the captured text itself.
 */
const SECRET_PATTERNS = [
  // A JWT, wherever it appears — three base64url runs joined by dots. The per-run minimum is low on
  // purpose: a token with few claims has a short middle segment, and at 16 a session cookie carrying one
  // slipped through. Over-redacting an unusual filename is the safe direction to err in.
  { pattern: /[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, replacement: '<redacted-jwt>' },
  // `Bearer <anything>` / `Basic <anything>`, for opaque tokens a JWT pattern would miss.
  { pattern: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, replacement: '$1 <redacted>' },
  // A value under a key that names a credential, in JSON or in a header line.
  {
    pattern: /("(?:[a-z_-]*(?:token|password|secret|api[_-]?key|authorization|cookie)[a-z_-]*)"\s*:\s*")[^"]{4,}"/gi,
    replacement: '$1<redacted>"'
  }
];

/**
 * Headers whose whole value is a credential.
 *
 * Redacted by name rather than by matching the value's shape, which is the only complete rule available:
 * a session cookie can be any opaque string, so nothing about its contents identifies it — but its header
 * name does, and that is known exactly.
 */
const CREDENTIAL_HEADERS = new Set(['set-cookie', 'cookie', 'authorization', 'proxy-authorization']);

const redactHeaderValue = (name, value) =>
  (CREDENTIAL_HEADERS.has(String(name).toLowerCase()) ? '<redacted>' : redactSecrets(String(value)));

const redactSecrets = (text) => {
  if (typeof text !== 'string' || !text) return text;
  return SECRET_PATTERNS.reduce((acc, { pattern, replacement }) => acc.replace(pattern, replacement), text);
};

// The generated script needs this to reach `exec.scenario`, which is what scopes the guard below to one
// scenario rather than to the whole test.
const SAMPLE_IMPORT = 'import exec from \'k6/execution\';';

/**
 * The lines that emit a step's sample.
 *
 * Guarded on the scenario's first iteration, which bounds the output to one sample per step per flow by
 * construction rather than by a cap applied afterwards — under 200 VUs an unguarded log would produce a
 * line per request and drown the stream it shares with k6's diagnostics.
 *
 * `exec.scenario.iterationInTest` and not `__VU === 1 && __ITER === 0`: k6 allocates VU numbers from one
 * pool across every scenario, so exactly one flow in the whole run contains the VU numbered 1 — and which
 * flow that is changes between runs. Verified against k6 v2.2.0 on a three-scenario script: VU 1 landed in
 * a different scenario on two consecutive runs, so the earlier guard recorded samples for one arbitrary
 * flow's endpoints and none for the rest. `iterationInTest` is counted per scenario and starts at 0, so
 * every flow records its own steps exactly once.
 *
 * Request headers are deliberately not captured. They carry the resolved Authorization value, and they
 * are already visible on the request's own tab, so capturing them would move a credential into the
 * renderer for no reading the user cannot already get.
 */
const buildSampleLines = (step, stepIndex, responseVar) => {
  const name = toJsLiteral(nameTagFor(step, stepIndex));
  const limit = MAX_SAMPLE_BODY_CHARS;

  return [
    `  if (exec.scenario.iterationInTest === 0) {`,
    `    console.log(${toJsLiteral(SAMPLE_MARKER)} + JSON.stringify({`,
    `      name: ${name},`,
    `      method: ${responseVar}.request ? ${responseVar}.request.method : null,`,
    `      url: ${responseVar}.request ? ${responseVar}.request.url : null,`,
    `      requestBody: ${responseVar}.request ? String(${responseVar}.request.body || '').slice(0, ${limit}) : null,`,
    `      status: ${responseVar}.status,`,
    `      responseHeaders: ${responseVar}.headers || {},`,
    `      responseBody: String(${responseVar}.body || '').slice(0, ${limit})`,
    `    }));`,
    `  }`
  ];
};

/**
 * Top-level keys the request sent as an empty string.
 *
 * An unresolved `{{variable}}` does not fail loudly: the template resolves to nothing and the run sends
 * `"workflow_id": ""` for its whole duration. Services commonly answer that with a validation error at
 * HTTP 200, so `http_req_failed` counts none of it and the run reports a clean pass over a p95 that
 * measures the validation path. Naming the field is what turns a wasted run into a one-line diagnosis.
 *
 * Only the top level, and only an exactly empty string: a nested or merely suspicious value would make the
 * warning a guess, and a warning that cries wolf is one the reader learns to scroll past.
 */
const emptyRequestFields = (requestBody) => {
  if (!requestBody) return [];

  let parsed;
  try {
    parsed = JSON.parse(requestBody);
  } catch {
    // Not JSON, so there are no fields to name.
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];

  return Object.entries(parsed).filter(([, value]) => value === '').map(([key]) => key);
};

/**
 * The JSON payload, whether or not k6 wrapped it.
 *
 * k6 does not print `console.log` output verbatim: it emits its own logfmt line and puts the message in a
 * quoted field, then appends more fields after it —
 * `time="…" level=info msg="__BRUNO_SAMPLE__{…}" source=console`. So the payload is backslash-escaped
 * *and* does not run to the end of the line, which is why it cannot be recovered by trimming: the end has
 * to be found at the first quote the escaping did not produce.
 *
 * Verified against k6 v2.2.0. Both facts were only visible from a real run — parsing the slice directly
 * fails on every line k6 actually writes.
 */
const unwrapLogfmtValue = (rest) => {
  let out = '';

  for (let index = 0; index < rest.length; index++) {
    const character = rest[index];
    // A backslash means the next character stands for itself. This is what maps the field's `\"` back to
    // `"` and its `\\` back to `\` — so a newline the payload encoded as `\n`, which the field carries
    // as `\\n`, survives as the `\n` that JSON itself needs.
    if (character === '\\') {
      out += rest[index + 1] ?? '';
      index++;
      continue;
    }
    // A quote the escaping did not produce closes the field; anything after it belongs to k6.
    if (character === '"') break;
    out += character;
  }

  return out;
};

const readPayload = (rest) => {
  // The bare form first, so this keeps working if k6 ever stops wrapping console output.
  for (const attempt of [rest, unwrapLogfmtValue(rest)]) {
    try {
      return JSON.parse(attempt);
    } catch {
      // Try the next shape; a sample that cannot be read is dropped rather than shown half-decoded.
    }
  }

  return null;
};

/**
 * The JSON a marked line carries, or null when the line is not one.
 *
 * Shared by every kind of payload the script emits: the marker scan and the logfmt unwrapping are
 * properties of how k6 writes console output, not of what is being written.
 */
const readMarkedPayload = (line, marker) => {
  if (typeof line !== 'string') return null;

  const markerIndex = line.indexOf(marker);
  if (markerIndex === -1) return null;

  return readPayload(line.slice(markerIndex + marker.length));
};

/**
 * A sample read back off the stderr stream, or null for any other line.
 *
 * Every captured string is redacted here rather than at the point of display: the sample travels through
 * IPC and into the store, and redacting only on render would leave the credential in both.
 */
const parseSampleLine = (line) => {
  const parsed = readMarkedPayload(line, SAMPLE_MARKER);
  if (!parsed?.name) return null;

  return {
    name: parsed.name,
    method: parsed.method || null,
    url: redactSecrets(parsed.url) || null,
    requestBody: redactSecrets(parsed.requestBody) || null,
    status: Number.isFinite(parsed.status) ? parsed.status : null,
    responseHeaders: Object.fromEntries(
      Object.entries(parsed.responseHeaders || {}).map(([key, value]) => [key, redactHeaderValue(key, value)])
    ),
    responseBody: redactSecrets(parsed.responseBody) || null
  };
};

module.exports = {
  SAMPLE_MARKER,
  SAMPLE_IMPORT,
  MAX_SAMPLE_BODY_CHARS,
  buildSampleLines,
  emptyRequestFields,
  parseSampleLine,
  readMarkedPayload,
  redactHeaderValue,
  redactSecrets
};
