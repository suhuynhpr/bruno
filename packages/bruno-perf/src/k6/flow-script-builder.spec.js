const vm = require('vm');
const acorn = require('acorn');
const { buildK6FlowScript, allocateVusByWeight } = require('./flow-script-builder');

const literalStep = (overrides = {}) => ({
  method: 'GET',
  urlSegments: [{ literal: 'https://api.example.com/users' }],
  headerSegments: [],
  bodyTextSegments: null,
  extractVars: [],
  ...overrides
});

const wsStep = (overrides = {}) => ({
  kind: 'ws',
  urlSegments: [{ literal: 'wss://api.example.com/signal' }],
  headerSegments: [],
  messageSegments: [],
  extractVars: [],
  ...overrides
});

describe('allocateVusByWeight', () => {
  it('splits VUs proportionally when the total divides evenly', () => {
    const flows = [{ weightPercent: 70 }, { weightPercent: 30 }];
    expect(allocateVusByWeight(10, flows)).toEqual([7, 3]);
  });

  it('always sums to the requested total even when rounding does not divide evenly', () => {
    const flows = [{ weightPercent: 70 }, { weightPercent: 30 }];
    const allocations = allocateVusByWeight(7, flows);
    expect(allocations.reduce((sum, v) => sum + v, 0)).toBe(7);
  });

  it('gives the largest remainder to the flow with the biggest fractional share', () => {
    // 33.33/33.33/33.33 of 10 -> floors [3,3,3] sum 9, remainder 1 goes to the first tied flow
    const flows = [{ weightPercent: 34 }, { weightPercent: 33 }, { weightPercent: 33 }];
    expect(allocateVusByWeight(10, flows)).toEqual([4, 3, 3]);
  });

  it('guarantees at least 1 VU to a flow with nonzero weight instead of flooring it to 0', () => {
    // 5% of 10 floors to 0, which would make k6 reject the whole scenario (all stages target 0).
    const flows = [{ weightPercent: 95 }, { weightPercent: 5 }];
    expect(allocateVusByWeight(10, flows)).toEqual([9, 1]);
  });

  it('still sums to the requested total when borrowing a VU for a low-weight flow', () => {
    const flows = [{ weightPercent: 1 }, { weightPercent: 1 }, { weightPercent: 98 }];
    const allocations = allocateVusByWeight(10, flows);
    expect(allocations.reduce((sum, v) => sum + v, 0)).toBe(10);
    expect(allocations[0]).toBeGreaterThanOrEqual(1);
    expect(allocations[1]).toBeGreaterThanOrEqual(1);
  });
});

describe('buildK6FlowScript', () => {
  it('produces a scenario per flow sized by weightPercent', () => {
    const script = buildK6FlowScript({
      flows: [
        { uid: 'a', name: 'Browse', weightPercent: 70, steps: [literalStep()] },
        { uid: 'b', name: 'Checkout', weightPercent: 30, steps: [literalStep()] }
      ],
      config: { vus: 10, durationSeconds: 60, rampUpSeconds: 0 }
    });

    expect(script).toContain('"flow_0_a":{"executor":"ramping-vus","exec":"flow_0_a","startVUs":0,"stages":[{"duration":"60s","target":7}]}');
    expect(script).toContain('"flow_1_b":{"executor":"ramping-vus","exec":"flow_1_b","startVUs":0,"stages":[{"duration":"60s","target":3}]}');
    expect(script).toContain('export function flow_0_a() {');
    expect(script).toContain('export function flow_1_b() {');
  });

  it('chains an extracted variable from one step into the next step\'s url and headers', () => {
    const script = buildK6FlowScript({
      flows: [
        {
          uid: 'a',
          name: 'Login then fetch',
          weightPercent: 100,
          steps: [
            literalStep({
              method: 'POST',
              urlSegments: [{ literal: 'https://api.example.com/login' }],
              bodyTextSegments: [{ literal: '{"user":"admin"}' }],
              extractVars: [{ name: 'authToken', path: 'token' }]
            }),
            literalStep({
              urlSegments: [{ literal: 'https://api.example.com/users/' }, { varName: 'authToken' }],
              headerSegments: [{ name: 'Authorization', segments: [{ literal: 'Bearer ' }, { varName: 'authToken' }] }]
            })
          ]
        }
      ],
      config: { vus: 5, durationSeconds: 30, rampUpSeconds: 0 }
    });

    expect(script).toContain('let authToken = res_0.json("token");');
    expect(script).toContain('"https://api.example.com/users/" + authToken');
    expect(script).toContain('"Authorization": "Bearer " + authToken');
  });

  it('generates syntactically valid JavaScript for a multi-step chained flow', () => {
    const script = buildK6FlowScript({
      flows: [
        {
          uid: 'a',
          name: 'Login then fetch',
          weightPercent: 100,
          steps: [
            literalStep({
              method: 'POST',
              bodyTextSegments: [{ literal: '{"user":"admin"}' }],
              extractVars: [{ name: 'authToken', path: 'token' }]
            }),
            literalStep({ headerSegments: [{ name: 'Authorization', segments: [{ varName: 'authToken' }] }] })
          ]
        }
      ],
      config: {}
    });

    // k6's `import`/`export` syntax isn't valid plain Node source; strip the module wrapper and
    // verify the remaining function bodies parse as valid JavaScript.
    const body = script.replace(/^import.*$/gm, '').replace(/export (const|function)/g, '$1');
    expect(() => new vm.Script(body)).not.toThrow();
  });

  it('rejects an extract-var name that is not a valid JS identifier', () => {
    expect(() =>
      buildK6FlowScript({
        flows: [
          {
            uid: 'a',
            name: 'Bad flow',
            weightPercent: 100,
            steps: [literalStep({ extractVars: [{ name: '1-bad-name', path: 'token' }] })]
          }
        ],
        config: {}
      })
    ).toThrow(/not a valid extract-var name/);
  });

  it('rejects the same extract-var name declared twice in one flow', () => {
    expect(() =>
      buildK6FlowScript({
        flows: [
          {
            uid: 'a',
            name: 'Duplicate names',
            weightPercent: 100,
            steps: [
              literalStep({ extractVars: [{ name: 'token', path: 'a' }] }),
              literalStep({ extractVars: [{ name: 'token', path: 'b' }] })
            ]
          }
        ],
        config: {}
      })
    ).toThrow(/declared more than once/);
  });

  it('applies the configured thresholds', () => {
    const script = buildK6FlowScript({
      flows: [{ uid: 'a', name: 'Solo', weightPercent: 100, steps: [literalStep()] }],
      config: { thresholds: { p95Ms: 250, maxErrorRate: 0.02 } }
    });

    expect(script).toContain('"http_req_duration":["p(95)<250"]');
    expect(script).toContain('"http_req_failed":["rate<0.02"]');
  });

  it('imports only k6/ws when a flow has no http steps', () => {
    const script = buildK6FlowScript({
      flows: [{ uid: 'a', name: 'Signal only', weightPercent: 100, steps: [wsStep()] }],
      config: {}
    });

    expect(script).toContain('import ws from \'k6/ws\';');
    expect(script).not.toContain('import http from \'k6/http\';');
  });

  it('imports both http and ws when a flow mixes step kinds', () => {
    const script = buildK6FlowScript({
      flows: [{ uid: 'a', name: 'Mixed', weightPercent: 100, steps: [literalStep(), wsStep()] }],
      config: {}
    });

    expect(script).toContain('import http from \'k6/http\';');
    expect(script).toContain('import ws from \'k6/ws\';');
  });

  it('sends each configured message on open and connects with the resolved headers', () => {
    const script = buildK6FlowScript({
      flows: [
        {
          uid: 'a',
          name: 'Signal',
          weightPercent: 100,
          steps: [
            wsStep({
              headerSegments: [{ name: 'Authorization', segments: [{ literal: 'Bearer secret' }] }],
              messageSegments: [[{ literal: '{"sdp":"offer"}' }]]
            })
          ]
        }
      ],
      config: {}
    });

    expect(script).toContain('ws.connect("wss://api.example.com/signal", { headers: { "Authorization": "Bearer secret" }, tags: { name: "step 1" } }');
    expect(script).toContain('socket.send("{\\"sdp\\":\\"offer\\"}");');
    expect(script).toContain('check(res_0, { "ws connected": (r) => r && r.status === 101 }, { name: "step 1" });');
  });

  it('extracts a value from the first WS message using the pluck helper', () => {
    const script = buildK6FlowScript({
      flows: [
        {
          uid: 'a',
          name: 'Signal',
          weightPercent: 100,
          steps: [wsStep({ extractVars: [{ name: 'answerSdp', path: 'sdp' }] })]
        }
      ],
      config: {}
    });

    expect(script).toContain('function pluck(obj, path)');
    expect(script).toContain('let answerSdp = (wsMsg_0 ? pluck(JSON.parse(wsMsg_0), "sdp") : undefined);');
  });

  it('omits the pluck helper when no WS step declares an extract var', () => {
    const script = buildK6FlowScript({
      flows: [{ uid: 'a', name: 'Signal', weightPercent: 100, steps: [wsStep()] }],
      config: {}
    });

    expect(script).not.toContain('function pluck');
  });

  it('chains an extracted variable from an http step into a later WS step message', () => {
    const script = buildK6FlowScript({
      flows: [
        {
          uid: 'a',
          name: 'Login then signal',
          weightPercent: 100,
          steps: [
            literalStep({ extractVars: [{ name: 'authToken', path: 'token' }] }),
            wsStep({ messageSegments: [[{ literal: '{"token":"' }, { varName: 'authToken' }, { literal: '"}' }]] })
          ]
        }
      ],
      config: {}
    });

    expect(script).toContain('socket.send("{\\"token\\":\\"" + authToken + "\\"}");');
  });

  it('generates syntactically valid JavaScript for a flow mixing http and ws steps with extraction', () => {
    const script = buildK6FlowScript({
      flows: [
        {
          uid: 'a',
          name: 'Mixed flow',
          weightPercent: 100,
          steps: [
            literalStep({ extractVars: [{ name: 'authToken', path: 'token' }] }),
            wsStep({
              messageSegments: [[{ varName: 'authToken' }]],
              extractVars: [{ name: 'answerSdp', path: 'sdp' }]
            })
          ]
        }
      ],
      config: {}
    });

    const body = script.replace(/^import.*$/gm, '').replace(/export (const|function)/g, '$1');
    expect(() => new vm.Script(body)).not.toThrow();
  });
});

describe('buildK6FlowScript - data file', () => {
  const flow = {
    uid: 'f1',
    name: 'Login',
    weightPercent: 100,
    steps: [
      {
        kind: 'http',
        method: 'POST',
        urlSegments: [{ literal: 'https://api.example.com/login' }],
        headerSegments: [],
        bodyTextSegments: [{ literal: '{"u":"' }, { dataColumn: 'username' }, { literal: '"}' }],
        extractVars: []
      }
    ]
  };

  it('binds a row per iteration inside every scenario function', () => {
    const script = buildK6FlowScript({
      flows: [flow],
      config: {},
      dataSource: { jsonPath: '/tmp/rows.json', mode: 'unique-per-vu' }
    });

    expect(script).toContain('import { SharedArray } from \'k6/data\';');
    expect(script).toContain('export function flow_0_f1() {\n  const __row = DATA[(__VU - 1) % DATA.length];');
    expect(script).toContain('"{\\"u\\":\\"" + __row["username"] + "\\"}"');
  });

  it('names the orphaned column instead of emitting a dangling row reference', () => {
    expect(() => buildK6FlowScript({ flows: [flow], config: {} })).toThrow(/\{\{username\}\}.*no data file is loaded/);
  });

  it('emits no data-file machinery when nothing references a column', () => {
    const plainFlow = { ...flow, steps: [{ ...flow.steps[0], bodyTextSegments: [{ literal: '{}' }] }] };
    const script = buildK6FlowScript({ flows: [plainFlow], config: {} });

    expect(script).not.toContain('SharedArray');
    expect(script).not.toContain('__row');
  });
});

describe('buildK6FlowScript - extract sources', () => {
  const httpFlow = (extractVars) => ({
    uid: 'f1',
    name: 'Login',
    weightPercent: 100,
    steps: [
      {
        kind: 'http',
        method: 'GET',
        urlSegments: [{ literal: 'https://api.example.com/login' }],
        headerSegments: [],
        bodyTextSegments: null,
        extractVars
      }
    ]
  });

  it('reads a JSON property path when no source is given, preserving existing flows', () => {
    const script = buildK6FlowScript({ flows: [httpFlow([{ name: 'token', path: 'data.access_token' }])], config: {} });

    expect(script).toContain('let token = res_0.json("data.access_token");');
    expect(script).not.toContain('function header(');
  });

  it('reads a response header case-insensitively', () => {
    const script = buildK6FlowScript({
      flows: [httpFlow([{ name: 'redirectTo', source: 'header', path: 'Location' }])],
      config: {}
    });

    expect(script).toContain('let redirectTo = header(res_0, "Location");');
    expect(script).toContain('if (keys[i].toLowerCase() === target) return headers[keys[i]];');
  });

  it('reads the status code without needing a path', () => {
    const script = buildK6FlowScript({
      flows: [httpFlow([{ name: 'code', source: 'status', path: '' }])],
      config: {}
    });

    expect(script).toContain('let code = res_0.status;');
  });

  it('reads the first capture group of a regex over the raw body', () => {
    const script = buildK6FlowScript({
      flows: [httpFlow([{ name: 'csrf', source: 'regex', path: 'value="(\\w+)"' }])],
      config: {}
    });

    expect(script).toContain('let csrf = firstMatch(res_0.body, "value=\\"(\\\\w+)\\"");');
    expect(script).toContain('return match[1] !== undefined ? match[1] : match[0];');
  });

  it('emits each helper only when a source actually needs it', () => {
    const script = buildK6FlowScript({
      flows: [httpFlow([{ name: 'code', source: 'status', path: '' }])],
      config: {}
    });

    expect(script).not.toContain('function header(');
    expect(script).not.toContain('function firstMatch(');
    expect(script).not.toContain('function pluck(');
  });

  it('rejects an invalid regex naming the variable, rather than failing inside k6', () => {
    expect(() =>
      buildK6FlowScript({ flows: [httpFlow([{ name: 'bad', source: 'regex', path: '([' }])], config: {} })
    ).toThrow(/Extract var "bad".*invalid regex/);
  });

  it('rejects an unknown source', () => {
    expect(() =>
      buildK6FlowScript({ flows: [httpFlow([{ name: 'x', source: 'cookie', path: 'a' }])], config: {} })
    ).toThrow(/unknown source "cookie"/);
  });

  it('rejects a non-status source with an empty path', () => {
    expect(() =>
      buildK6FlowScript({ flows: [httpFlow([{ name: 'x', source: 'header', path: '  ' }])], config: {} })
    ).toThrow(/needs a path/);
  });

  it('reads WS handshake headers off the response but regex off the message', () => {
    const wsFlow = {
      uid: 'f2',
      name: 'Socket',
      weightPercent: 100,
      steps: [
        {
          kind: 'ws',
          urlSegments: [{ literal: 'wss://example.com' }],
          headerSegments: [],
          messageSegments: [],
          extractVars: [
            { name: 'proto', source: 'header', path: 'Sec-WebSocket-Protocol' },
            { name: 'id', source: 'regex', path: 'id:(\\d+)' }
          ]
        }
      ]
    };
    const script = buildK6FlowScript({ flows: [wsFlow], config: {} });

    expect(script).toContain('let proto = header(res_0, "Sec-WebSocket-Protocol");');
    expect(script).toContain('let id = firstMatch(wsMsg_0, "id:(\\\\d+)");');
  });
});

describe('per-step name tag', () => {
  const flowWith = (steps) => [{ uid: 'f1', name: 'Reads', weightPercent: 100, steps }];

  it('tags each request with the step name so grouping is per endpoint, not per URL', () => {
    // Left untagged, k6 defaults `name` to the URL — so an id in the path makes every iteration a
    // distinct "endpoint" and the failure breakdown lists variants instead of naming the endpoint.
    const steps = [
      literalStep({ name: 'List groups', urlSegments: [{ literal: 'https://api.example.com/groups/' }, { dataColumn: 'group_id' }] })
    ];

    const script = buildK6FlowScript({
      flows: flowWith(steps),
      config: { vus: 5 },
      dataSource: { jsonPath: '/tmp/rows.json', mode: 'sequential', columns: ['group_id'] }
    });

    expect(script).toContain('tags: { name: "List groups" }');
  });

  it('falls back to the step position when a step carries no name', () => {
    const script = buildK6FlowScript({ flows: flowWith([literalStep(), literalStep()]), config: { vus: 2 } });

    expect(script).toContain('tags: { name: "step 1" }');
    expect(script).toContain('tags: { name: "step 2" }');
  });

  it('escapes a step name rather than splicing it into the script as source', () => {
    const script = buildK6FlowScript({
      flows: flowWith([literalStep({ name: 'Say "hi" \\ then quit' })]),
      config: { vus: 2 }
    });

    expect(() => acorn.parse(script, { ecmaVersion: 2022, sourceType: 'module' })).not.toThrow();
  });

  it('tags a websocket step too', () => {
    const script = buildK6FlowScript({ flows: flowWith([wsStep({ name: 'Signal' })]), config: { vus: 2 } });

    expect(script).toContain('tags: { name: "Signal" }');
  });
});

describe('the setup phase', () => {
  const flowWith = (steps) => [{ uid: 'f1', name: 'Reads', weightPercent: 100, steps }];
  const loginStep = (overrides = {}) => ({
    method: 'POST',
    name: 'Login',
    urlSegments: [{ literal: 'https://api.example.com/login' }],
    headerSegments: [],
    bodyTextSegments: [{ literal: '{"u":"a"}' }],
    extractVars: [{ name: 'access_token', source: 'body', path: 'data.token' }],
    ...overrides
  });
  const parse = (script) => acorn.parse(script, { ecmaVersion: 2022, sourceType: 'module' });

  it('changes nothing when no setup phase is configured', () => {
    const script = buildK6FlowScript({ flows: flowWith([literalStep()]), config: { vus: 2 } });

    expect(script).not.toContain('export function setup');
    // The exec signature stays bare, so a test without setup generates what it always did.
    expect(script).toContain('export function flow_0_f1() {');
  });

  it('returns each captured value from setup and binds it in every flow', () => {
    const script = buildK6FlowScript({
      flows: flowWith([literalStep()]),
      setup: { steps: [loginStep()] },
      config: { vus: 2 }
    });

    expect(script).toContain('export function setup() {');
    expect(script).toContain('let access_token = res_0.json("data.token");');
    expect(script).toContain('return { "access_token": access_token };');
    expect(script).toContain('export function flow_0_f1(__setup) {');
    expect(script).toContain('const access_token = __setup["access_token"];');
    expect(() => parse(script)).not.toThrow();
  });

  it('binds setup values in every flow, not only the first', () => {
    const script = buildK6FlowScript({
      flows: [
        { uid: 'f1', name: 'A', weightPercent: 50, steps: [literalStep()] },
        { uid: 'f2', name: 'B', weightPercent: 50, steps: [literalStep()] }
      ],
      setup: { steps: [loginStep()] },
      config: { vus: 4 }
    });

    expect(script.match(/const access_token = __setup\["access_token"\];/g)).toHaveLength(2);
  });

  it('lets a flow step use a setup value through a template segment', () => {
    const script = buildK6FlowScript({
      flows: flowWith([
        literalStep({
          headerSegments: [{ name: 'Authorization', segments: [{ literal: 'Bearer ' }, { varName: 'access_token' }] }]
        })
      ]),
      setup: { steps: [loginStep()] },
      config: { vus: 2 }
    });

    expect(script).toContain('"Authorization": "Bearer " + access_token');
    expect(() => parse(script)).not.toThrow();
  });

  // Both compile to a binding of the same identifier in the same function, so the script would not
  // parse. Caught with a message naming the setup phase rather than blaming the flow.
  it('rejects a flow capture that reuses a setup name', () => {
    expect(() =>
      buildK6FlowScript({
        flows: flowWith([literalStep({ extractVars: [{ name: 'access_token', source: 'body', path: 'x' }] })]),
        setup: { steps: [loginStep()] },
        config: { vus: 2 }
      })
    ).toThrow(/captured in the setup step and again in flow "Reads"/);
  });

  it('rejects a setup step that reads from the data file, which has no row yet', () => {
    expect(() =>
      buildK6FlowScript({
        flows: flowWith([literalStep()]),
        setup: { steps: [loginStep({ bodyTextSegments: [{ dataColumn: 'username' }] })] },
        config: { vus: 2 },
        dataSource: { jsonPath: '/tmp/rows.json', mode: 'sequential', columns: ['username'] }
      })
    ).toThrow(/setup runs once before any virtual user exists/);
  });

  it('pulls in a helper a setup step needs even when no flow step uses it', () => {
    const script = buildK6FlowScript({
      flows: flowWith([literalStep()]),
      setup: { steps: [loginStep({ extractVars: [{ name: 'csrf', source: 'regex', path: 'value="(\\w+)"' }] })] },
      config: { vus: 2 }
    });

    expect(script).toContain('function firstMatch(');
    expect(() => parse(script)).not.toThrow();
  });
});

describe('per-endpoint thresholds in the generated script', () => {
  const flowWith = (steps) => [{ uid: 'f1', name: 'Reads', weightPercent: 100, steps }];

  it('scopes a step\'s limit to that step\'s name tag, alongside the run-wide ones', () => {
    const script = buildK6FlowScript({
      flows: flowWith([literalStep({ name: 'List groups', thresholds: { p95Ms: 200 } })]),
      config: { vus: 5, thresholds: { p95Ms: 500, maxErrorRate: 0.01 } }
    });

    expect(script).toContain('"http_req_duration{name:List groups}":["p(95)<200"]');
    expect(script).toContain('"http_req_duration":["p(95)<500"]');
  });

  it('still parses with a limit on a name that needed sanitizing', () => {
    // An unsanitized `}` here would make k6 reject the whole options object rather than one
    // threshold, so the run would never start.
    const script = buildK6FlowScript({
      flows: flowWith([literalStep({ name: 'odd}name', thresholds: { p95Ms: 200 } })]),
      config: { vus: 2 }
    });

    expect(script).toContain('"http_req_duration{name:odd name}":["p(95)<200"]');
    expect(() => acorn.parse(script, { ecmaVersion: 2022, sourceType: 'module' })).not.toThrow();
  });

  it('emits no per-endpoint entry when no step declares a limit', () => {
    const script = buildK6FlowScript({ flows: flowWith([literalStep()]), config: { vus: 2 } });

    expect(script).not.toContain('{name:');
  });
});

describe('generated script is parseable JavaScript', () => {
  const parse = (script) => acorn.parse(script, { ecmaVersion: 2022, sourceType: 'module' });

  // A flow uid reaches the script as an `export function` name, so any uid character that is not
  // valid in a JS identifier would make k6 fail to load the script rather than fail a threshold.
  it('parses when flow uids are uuids, which contain hyphens', () => {
    const flows = [
      { uid: '3f2a1b4c-9d8e-4f7a-b6c5-1e2d3f4a5b6c', name: 'Browse', weightPercent: 60, steps: [literalStep()] },
      { uid: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', name: 'Checkout', weightPercent: 40, steps: [literalStep()] }
    ];

    const script = buildK6FlowScript({ flows, config: { vus: 10 } });

    expect(() => parse(script)).not.toThrow();
  });

  it('parses when a flow uid is hand-written with dots and spaces', () => {
    const flows = [{ uid: 'read apis.v2', name: 'Reads', weightPercent: 100, steps: [literalStep()] }];

    expect(() => parse(buildK6FlowScript({ flows, config: { vus: 5 } }))).not.toThrow();
  });

  it('keeps scenario keys unique when two uids sanitize to the same characters', () => {
    const flows = [
      { uid: 'a-b', name: 'First', weightPercent: 50, steps: [literalStep()] },
      { uid: 'a_b', name: 'Second', weightPercent: 50, steps: [literalStep()] }
    ];

    const script = buildK6FlowScript({ flows, config: { vus: 10 } });
    const names = [...script.matchAll(/export function (\w+)\(/g)].map((m) => m[1]);

    expect(new Set(names).size).toBe(2);
    expect(() => parse(script)).not.toThrow();
  });

  it('every scenario exec names a function the script actually exports', () => {
    const flows = [
      { uid: '3f2a1b4c-9d8e-4f7a-b6c5-1e2d3f4a5b6c', name: 'Browse', weightPercent: 100, steps: [literalStep()] }
    ];

    const script = buildK6FlowScript({ flows, config: { vus: 10 } });
    const exported = [...script.matchAll(/export function (\w+)\(/g)].map((m) => m[1]);
    const execs = [...script.matchAll(/"exec":"([^"]+)"/g)].map((m) => m[1]);

    expect(execs).not.toHaveLength(0);
    execs.forEach((exec) => expect(exported).toContain(exec));
  });
});

describe('buildK6FlowScript — assertions', () => {
  const flowWith = (step) => [{ uid: 'f1', name: 'Flow', weightPercent: 100, steps: [step] }];
  const config = { vus: 2, durationSeconds: 10, thresholds: { p95Ms: 500, maxErrorRate: 0.01 } };
  const httpStep = (extra) => ({
    kind: 'http',
    name: 'Get users',
    method: 'GET',
    urlSegments: [{ text: 'https://api.example.com/users' }],
    ...extra
  });

  // k6 does not carry a request's tags onto a check, so the endpoint tag has to be passed to check()
  // as well — without it every assertion's result is filed under no endpoint at all.
  it('tags a step\'s checks with the same endpoint its metrics carry', () => {
    const script = buildK6FlowScript({ flows: flowWith(httpStep()), config });
    expect(script).toContain('check(res_0, { "a response arrived and was not a 5xx": (r) => r.status > 0 && r.status < 500 }, { name: "Get users" });');
  });

  it('emits a declared assertion beside the built-in check', () => {
    const script = buildK6FlowScript({
      flows: flowWith(httpStep({ assertions: [{ kind: 'body', path: 'data.id', operator: 'exists' }] })),
      config
    });
    expect(script).toContain(
      'check(res_0, { "a response arrived and was not a 5xx": (r) => r.status > 0 && r.status < 500, "data.id exists": (r) => r.body != null && r.json("data.id") != null }, { name: "Get users" });'
    );
  });

  it('scopes a checks threshold to the endpoint that declared the assertion', () => {
    const script = buildK6FlowScript({
      flows: flowWith(httpStep({ assertions: [{ kind: 'status', expected: 200 }] })),
      config
    });
    expect(JSON.parse(script.match(/thresholds: (\{.*\})\n/)[1])).toEqual({
      http_req_duration: ['p(95)<500'],
      http_req_failed: ['rate<0.01'],
      'checks{name:Get users}': ['rate>0.99']
    });
  });

  it('leaves the thresholds of a test that declares no assertion untouched', () => {
    const script = buildK6FlowScript({ flows: flowWith(httpStep()), config });
    expect(JSON.parse(script.match(/thresholds: (\{.*\})\n/)[1])).toEqual({
      http_req_duration: ['p(95)<500'],
      http_req_failed: ['rate<0.01']
    });
  });

  it('reports the flow step an invalid assertion sits on', () => {
    expect(() =>
      buildK6FlowScript({ flows: flowWith(httpStep({ assertions: [{ kind: 'duration', maxMs: -1 }] })), config })
    ).toThrow(/on step "Get users"/);
  });

  // Setup points are dropped by both hosts, so an assertion declared there would be evaluated and
  // then discarded — reported neither as passing nor as failing.
  it('refuses an assertion on a setup step, which is not measured', () => {
    expect(() =>
      buildK6FlowScript({
        flows: flowWith(httpStep()),
        config,
        setup: { steps: [httpStep({ name: 'Login', assertions: [{ kind: 'status', expected: 200 }] })] }
      })
    ).toThrow(/setup runs outside the measured load/);
  });
});

describe('buildK6FlowScript — recorded samples', () => {
  const httpStep = (name) => ({
    kind: 'http',
    name,
    method: 'GET',
    urlSegments: [{ literal: `https://api.example.com/${name}` }]
  });
  const flows = [{ uid: 'f1', name: 'Flow', weightPercent: 100, steps: [httpStep('Get users')] }];
  const config = { vus: 2, durationSeconds: 10 };

  const setupBlockOf = (script) => script.slice(script.indexOf('export function setup()'), script.indexOf('export function flow_0'));

  it('records a sample for a flow step', () => {
    expect(buildK6FlowScript({ flows, config })).toContain('exec.scenario.iterationInTest === 0');
  });

  // Verified against k6 v2.2.0: reading exec.scenario inside setup() throws "getting scenario information
  // outside of the VU context is not supported", and a throw in setup() aborts the whole run — so emitting
  // the sample there stops every test with a setup phase from running at all.
  it('records no sample in the setup phase, where reading the scenario aborts the run', () => {
    const script = buildK6FlowScript({ flows, config, setup: { steps: [httpStep('Login')] } });

    expect(setupBlockOf(script)).not.toContain('exec.scenario');
    expect(setupBlockOf(script)).not.toContain('__BRUNO_SAMPLE__');
    // The flow still records its own.
    expect(script.slice(script.indexOf('export function flow_0'))).toContain('exec.scenario.iterationInTest === 0');
  });

  it('leaves out the execution import when no flow step can record a sample', () => {
    const wsOnly = [{
      uid: 'f1',
      name: 'Flow',
      weightPercent: 100,
      steps: [{ kind: 'ws', name: 'Signal', urlSegments: [{ literal: 'wss://api.example.com/ws' }] }]
    }];

    expect(buildK6FlowScript({ flows: wsOnly, config })).not.toContain('k6/execution');
  });
});
