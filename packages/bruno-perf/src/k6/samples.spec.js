const { parseSampleLine, redactSecrets, buildSampleLines, emptyRequestFields, SAMPLE_MARKER } = require('./samples');

// The shape k6 v2.2.0 actually writes: its own logfmt line, the payload quoted and backslash-escaped
// inside msg=, and more fields appended after the closing quote.
const asK6Line = (payload) =>
  `time="2026-08-18T11:07:37+07:00" level=info msg="${SAMPLE_MARKER}${JSON.stringify(payload)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')}" source=console`;

const payload = (overrides) => ({
  name: 'running / status',
  method: 'POST',
  url: 'https://api.example.com/status',
  requestBody: '{"step_id":"step_07"}',
  status: 200,
  responseHeaders: { 'Content-Type': 'application/json' },
  responseBody: '{"ok":true}',
  ...overrides
});

describe('buildSampleLines', () => {
  // Bounded by construction rather than by a cap applied afterwards: under 200 VUs an unguarded log
  // would emit a line per request into the stream it shares with k6's diagnostics.
  it('records one sample per step, on its own scenario\'s first iteration', () => {
    const lines = buildSampleLines({ kind: 'http', name: 'Echo' }, 0, 'res_0').join('\n');

    expect(lines).toContain('if (exec.scenario.iterationInTest === 0)');
  });

  // k6 allocates VU numbers from one pool across every scenario, so exactly one flow in a run contains the
  // VU numbered 1 — and which flow changes between runs. Verified against k6 v2.2.0: guarding on it recorded
  // samples for one arbitrary flow and none for the rest.
  it('does not guard on the VU number, which is scoped to the run and not to the flow', () => {
    const lines = buildSampleLines({ kind: 'http', name: 'Echo' }, 0, 'res_0').join('\n');

    expect(lines).not.toContain('__VU');
  });

  // They carry the resolved Authorization value and are already readable on the request's own tab, so
  // capturing them would move a credential into the renderer for no reading the user cannot get already.
  it('never captures the request headers', () => {
    const lines = buildSampleLines({ kind: 'http', name: 'Echo' }, 0, 'res_0').join('\n');

    expect(lines).toContain('res_0.request.body');
    expect(lines).not.toContain('res_0.request.headers');
  });

  it('truncates both bodies', () => {
    const lines = buildSampleLines({ kind: 'http', name: 'Echo' }, 0, 'res_0').join('\n');

    expect(lines.match(/\.slice\(0, \d+\)/g)).toHaveLength(2);
  });
});

describe('parseSampleLine', () => {
  // Verified against k6 v2.2.0. Parsing the slice after the marker directly fails on every real line —
  // the payload is escaped and the line continues past it with k6's own fields.
  it('reads a sample out of the logfmt line k6 actually writes', () => {
    expect(parseSampleLine(asK6Line(payload()))).toEqual(payload());
  });

  it('reads a bare sample too, so it survives k6 not wrapping console output', () => {
    expect(parseSampleLine(SAMPLE_MARKER + JSON.stringify(payload()))).toEqual(payload());
  });

  it('keeps a body containing quotes and newlines intact through both layers of escaping', () => {
    const body = '{\n  "message": "he said \\"no\\""\n}';

    expect(parseSampleLine(asK6Line(payload({ responseBody: body }))).responseBody).toBe(body);
  });

  it('ignores every other line on the stream', () => {
    expect(parseSampleLine('time="..." level=warning msg="The test run was short"')).toBeNull();
    expect(parseSampleLine('k6 exited with code 99')).toBeNull();
    expect(parseSampleLine('')).toBeNull();
    expect(parseSampleLine(undefined)).toBeNull();
  });

  it('drops a sample it cannot decode rather than showing it half-read', () => {
    expect(parseSampleLine(`${SAMPLE_MARKER}{not json`)).toBeNull();
    // No name means nothing to file it under.
    expect(parseSampleLine(SAMPLE_MARKER + JSON.stringify({ status: 200 }))).toBeNull();
  });

  it('reports a request that never got a response as having no status', () => {
    expect(parseSampleLine(asK6Line(payload({ status: 0 }))).status).toBe(0);
    expect(parseSampleLine(asK6Line(payload({ status: null }))).status).toBeNull();
  });

  // Redacted on the way in, not on render: the sample travels through IPC and into the store, so
  // redacting at the point of display would leave the credential in both.
  it('redacts a credential the response echoed back', () => {
    const echoed = '{"headers":{"Authorization":"Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJhIn0.SIGNATUREvalue123456"}}';
    const parsed = parseSampleLine(asK6Line(payload({ responseBody: echoed })));

    expect(parsed.responseBody).not.toContain('SIGNATUREvalue123456');
    expect(parsed.responseBody).toContain('<redacted>');
  });

  // Redacted by header name, not by the value's shape: a session cookie can be any opaque string, so
  // nothing about its contents identifies it as a credential — its name does.
  it('redacts the whole value of a credential-bearing header, whatever shape it has', () => {
    const parsed = parseSampleLine(asK6Line(payload({
      responseHeaders: {
        'Set-Cookie': 'session=totally-opaque-value; HttpOnly',
        'Content-Type': 'application/json'
      }
    })));

    expect(parsed.responseHeaders['Set-Cookie']).toBe('<redacted>');
    expect(parsed.responseHeaders['Content-Type']).toBe('application/json');
  });
});

describe('redactSecrets', () => {
  // A token with few claims has a short middle segment; at a higher per-run minimum it slipped through.
  it('replaces a JWT with a short payload segment too', () => {
    expect(redactSecrets('session=eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.abcdefghijklmnopqrst'))
      .toBe('session=<redacted-jwt>');
  });

  it('replaces a JWT wherever it appears', () => {
    expect(redactSecrets('prefix eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJhYmMifQ.SIGNATUREaaaaaaaaaaaaaa suffix'))
      .toBe('prefix <redacted-jwt> suffix');
  });

  // A JWT pattern would miss an opaque token, which is just as much a credential.
  it('replaces an opaque bearer token', () => {
    expect(redactSecrets('Authorization: Bearer abc123def456ghi789')).toBe('Authorization: Bearer <redacted>');
  });

  it('replaces a value under a key that names a credential', () => {
    expect(redactSecrets('{"access_token":"opaque-value-here","name":"Huy"}'))
      .toBe('{"access_token":"<redacted>","name":"Huy"}');
  });

  it('leaves ordinary payloads alone', () => {
    const body = '{"workflow_id":"23f0a665623e4b92bf56a4e456a60173","step_id":"step_07"}';

    expect(redactSecrets(body)).toBe(body);
  });

  it('passes through what is not text', () => {
    expect(redactSecrets(null)).toBeNull();
    expect(redactSecrets('')).toBe('');
  });
});

describe('emptyRequestFields', () => {
  // An unresolved {{variable}} resolves to nothing rather than failing, so the run sends an empty field for
  // its whole duration — and a service that answers that with a validation error at HTTP 200 reports as a
  // clean pass over a p95 that measures the validation path.
  it('names the fields sent empty', () => {
    expect(emptyRequestFields('{"workflow_id":"","step_id":"step_02"}')).toEqual(['workflow_id']);
  });

  it('names every empty field, not just the first', () => {
    expect(emptyRequestFields('{"a":"","b":"x","c":""}')).toEqual(['a', 'c']);
  });

  it('finds nothing in a body whose fields are all filled', () => {
    expect(emptyRequestFields('{"workflow_id":"23f0a665","step_id":"step_02"}')).toEqual([]);
  });

  // A warning that cries wolf is one the reader learns to scroll past, so only an exactly empty string
  // counts — not a zero, not a null, not an empty collection.
  it('does not treat other falsy values as missing', () => {
    expect(emptyRequestFields('{"count":0,"flag":false,"maybe":null,"list":[],"nested":{}}')).toEqual([]);
  });

  it('says nothing about a body it cannot read as a JSON object', () => {
    expect(emptyRequestFields('name=&id=7')).toEqual([]);
    expect(emptyRequestFields('[{"a":""}]')).toEqual([]);
    expect(emptyRequestFields('')).toEqual([]);
    expect(emptyRequestFields(null)).toEqual([]);
  });
});
