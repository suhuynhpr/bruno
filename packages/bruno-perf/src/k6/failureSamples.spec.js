const { buildK6FlowScript } = require('./flow-script-builder');
const { parseFailureLine, FAILURES_PER_VU, failureChecksDeclaration } = require('./failureSamples');
const { SAMPLE_MARKER } = require('./samples');

const config = { vus: 4, durationSeconds: 10, rampUpSeconds: 0, thresholds: { p95Ms: 500, maxErrorRate: 0.01 } };
const lit = (value) => [{ literal: value }];
const httpStep = (overrides = {}) => ({
  kind: 'http',
  name: 'Get users',
  method: 'GET',
  urlSegments: lit('https://api.example.com/users'),
  headerSegments: [],
  bodyTextSegments: null,
  extractVars: [],
  assertions: [],
  ...overrides
});
const flowWith = (step) => [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [step] }];

describe('failure capture — generated script', () => {
  it('records the response only on the path the check already failed', () => {
    const script = buildK6FlowScript({ flows: flowWith(httpStep()), config });

    expect(script).toContain('const ok_0 = check(res_0,');
    expect(script).toContain('if (!ok_0 && __failureBudget > 0) {');
  });

  // The budget is per virtual user because k6 gives each one its own module instance, so there is no
  // shared counter to cap the run as a whole — this is what bounds the stream under load.
  it('bounds what one virtual user reports', () => {
    const script = buildK6FlowScript({ flows: flowWith(httpStep()), config });

    expect(script).toContain(`let __failureBudget = ${FAILURES_PER_VU};`);
    expect(script).toContain('__failureBudget--;');
  });

  // Built once at module load: a run evaluates the passing path millions of times and only the failing
  // ones need the array, so paying for it per iteration would tax every request to diagnose a few.
  it('declares a step\'s assertions at module scope, not inside the iteration', () => {
    const script = buildK6FlowScript({
      flows: flowWith(httpStep({ assertions: [{ kind: 'body', path: 'ok', operator: 'exists' }] })),
      config
    });

    const declaration = script.split('\n').find((line) => line.startsWith('const __checks_0_0 = '));
    expect(declaration).toContain('"ok exists"');
    expect(script.indexOf('const __checks_0_0')).toBeLessThan(script.indexOf('export const options'));
  });

  // One flow's array must not be the other's: two flows can hold a step at the same index, and a shared
  // name would make one flow's failure report the other's assertion names.
  it('keeps each flow\'s assertion arrays apart', () => {
    const script = buildK6FlowScript({
      flows: [
        { uid: 'a', name: 'A', weightPercent: 50, steps: [httpStep({ name: 'A step' })] },
        { uid: 'b', name: 'B', weightPercent: 50, steps: [httpStep({ name: 'B step' })] }
      ],
      config
    });

    expect(script).toContain('const __checks_0_0 = ');
    expect(script).toContain('const __checks_1_0 = ');
  });

  /**
   * The setup phase records no failures, for the same reason it records no samples: k6 tags its requests
   * `::setup` and both hosts drop those points, so there is no assertion row for a setup step to attach
   * a failure to. A setup failure still surfaces — it makes every flow step fail, and those are captured.
   */
  it('records nothing for the setup phase', () => {
    const script = buildK6FlowScript({
      flows: flowWith(httpStep()),
      config,
      setup: { steps: [{ ...httpStep({ name: 'Login' }), extractVars: [{ name: 'token', source: 'body', path: 'token' }] }] }
    });

    const setupBody = script.slice(script.indexOf('export function setup()'), script.indexOf('export function flow_0'));
    expect(setupBody).not.toContain('__failureBudget');
    expect(setupBody).not.toContain(SAMPLE_MARKER);
  });

  // A ws handshake that never connected hands check() a null — which is why the builtin ws predicate is
  // written `(r) => r && ...`. Reading a property off it here would throw and abort the iteration on the
  // very path being diagnosed.
  it('reads a failing response through a null-safe alias', () => {
    const script = buildK6FlowScript({
      flows: [{ uid: 'w', name: 'WS', weightPercent: 100, steps: [{
        kind: 'ws', name: 'Socket', urlSegments: lit('wss://api.example.com/ws'),
        headerSegments: [], messageSegments: [], extractVars: [], assertions: []
      }] }],
      config
    });

    expect(script).toContain('const __failed_0 = res_0 || {};');
    expect(script).toContain('__failed_0.status === undefined ? null : __failed_0.status');
  });

  it('names the assertions from the same list the check is built from', () => {
    const declaration = failureChecksDeclaration(
      httpStep({ assertions: [{ kind: 'status', expected: 200 }] }),
      0,
      0
    );

    expect(declaration).toBe(
      'const __checks_0_0 = [{ name: "a response arrived and was not a 5xx", fn: (r) => r.status > 0 && r.status < 500 }, { name: "status is 200", fn: (r) => r.status === 200 }];'
    );
  });
});

describe('parseFailureLine', () => {
  const payload = {
    name: 'running / status',
    failedChecks: ["success is 'true'"],
    method: 'POST',
    url: 'https://api.example.com/status',
    requestBody: '{"workflow_id":""}',
    status: 200,
    error: null,
    durationMs: 12.5,
    responseHeaders: { 'Content-Type': 'application/json' },
    responseBody: '{"success":false,"error":"workflow_id - String should have at least 1 character"}'
  };
  const logfmt = (data) =>
    `time="2026-08-18T16:05:29+07:00" level=info msg="__BRUNO_FAILURE__${JSON.stringify(data).replace(/["\\]/g, (c) => `\\${c}`)}" source=console`;

  it('reads the failure k6 actually wrote, logfmt wrapping and all', () => {
    expect(parseFailureLine(logfmt(payload))).toEqual(payload);
  });

  it('ignores a line that is not a failure', () => {
    expect(parseFailureLine('time="…" level=warning msg="Request Failed" source=console')).toBeNull();
    expect(parseFailureLine(`${SAMPLE_MARKER}{"name":"x"}`)).toBeNull();
    expect(parseFailureLine(null)).toBeNull();
  });

  // The whole point of capturing it: k6 reports a request that got no response with status 0 and puts
  // the reason here, so for a connection reset this field is the entire diagnosis.
  it('keeps the transport error for a request that never got a response', () => {
    const failure = parseFailureLine(logfmt({ ...payload, status: 0, error: 'dial: connection refused', responseBody: '' }));

    expect(failure.status).toBe(0);
    expect(failure.error).toBe('dial: connection refused');
    expect(failure.responseBody).toBeNull();
  });

  /**
   * Redacted here rather than at render: the payload travels through IPC and into the store, so redacting
   * on display would leave the credential in both. Proven necessary by a live run — a bearer token reached
   * a sample through the *response* body, because the endpoint echoed the request headers back.
   */
  it('redacts credentials before the failure leaves the parser', () => {
    const failure = parseFailureLine(logfmt({
      ...payload,
      responseBody: '{"echo":{"Authorization":"Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"}}',
      responseHeaders: { 'Set-Cookie': 'session=opaque-but-secret' }
    }));

    expect(failure.responseBody).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(failure.responseHeaders['Set-Cookie']).toBe('<redacted>');
  });

  it('drops a payload with no endpoint to attach it to', () => {
    expect(parseFailureLine(logfmt({ ...payload, name: undefined }))).toBeNull();
  });
});
