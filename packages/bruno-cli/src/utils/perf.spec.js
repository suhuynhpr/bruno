const fs = require('fs');
const os = require('os');
const path = require('path');
const { readPerfFlowFile, findStepItem, resolveFlows, compareToBaseline } = require('./perf');

const writeTempJson = (name, content) => {
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-perf-spec-')), name);
  fs.writeFileSync(filePath, typeof content === 'string' ? content : JSON.stringify(content));
  return filePath;
};

describe('readPerfFlowFile', () => {
  it('reads flows and config from a saved perf test', () => {
    const filePath = writeTempJson('a.perf-flow.json', {
      config: { vus: 25 },
      flows: [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [] }]
    });

    expect(readPerfFlowFile(filePath)).toEqual({
      config: { vus: 25 },
      setup: undefined,
      flows: [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [] }]
    });
  });

  // Left unread, a test whose flows reference a token the setup phase captures resolves that token
  // from the environment instead — usually to nothing — and `bru perf` sends unauthenticated requests
  // where the app sends authenticated ones.
  it('reads the setup phase the app saved', () => {
    const setup = { steps: [{ uid: 's1', itemName: 'Login', extractVars: [{ name: 'token', source: 'body', path: 'data.token' }] }] };
    const filePath = writeTempJson('a-setup.perf-flow.json', {
      setup,
      flows: [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [] }]
    });

    expect(readPerfFlowFile(filePath).setup).toEqual(setup);
  });

  it('defaults config when the file omits it', () => {
    const filePath = writeTempJson('b.perf-flow.json', { flows: [{ uid: 'f1', steps: [] }] });

    expect(readPerfFlowFile(filePath).config).toEqual({});
  });

  it('names the missing file rather than failing obscurely', () => {
    expect(() => readPerfFlowFile('/nope/missing.perf-flow.json')).toThrow(/Perf test file not found/);
  });

  it('reports a malformed file with the parser message', () => {
    const filePath = writeTempJson('c.perf-flow.json', '{ not json');

    expect(() => readPerfFlowFile(filePath)).toThrow(/not valid JSON/);
  });

  it('rejects a test with no flows', () => {
    const filePath = writeTempJson('d.perf-flow.json', { flows: [] });

    expect(() => readPerfFlowFile(filePath)).toThrow(/defines no flows/);
  });
});

describe('findStepItem', () => {
  const collection = {
    items: [
      { name: 'Login', type: 'http-request', pathname: '/c/auth/login.bru' },
      {
        name: 'auth',
        items: [{ name: 'Login', type: 'http-request', pathname: '/c/nested/login.bru' }]
      }
    ]
  };

  it('prefers the pathname, which is the reference that survives to disk', () => {
    const item = findStepItem(collection, { itemPathname: '/c/nested/login.bru', itemName: 'Login' });

    expect(item.pathname).toBe('/c/nested/login.bru');
  });

  it('falls back to the name for flows saved before pathnames were recorded', () => {
    const item = findStepItem(collection, { itemName: 'Login' });

    expect(item.pathname).toBe('/c/auth/login.bru');
  });

  it('falls back to the name when the recorded pathname no longer exists', () => {
    const item = findStepItem(collection, { itemPathname: '/c/moved/login.bru', itemName: 'Login' });

    expect(item.pathname).toBe('/c/auth/login.bru');
  });

  it('returns null when neither reference matches', () => {
    expect(findStepItem(collection, { itemName: 'Gone' })).toBeNull();
  });
});

describe('resolveFlows', () => {
  const collection = { items: [{ name: 'Get', type: 'http-request', pathname: '/c/get.bru' }], root: {} };

  it('rejects a step whose request no longer exists, naming it', async () => {
    const flows = [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [{ itemName: 'Deleted' }] }];

    await expect(
      resolveFlows({ flows, collection, envVariables: {}, runtimeVariables: {}, processEnvVars: {} })
    ).rejects.toThrow(/Couldn't find the request "Deleted" used by flow "Browse"/);
  });

  it('rejects a step type the CLI cannot run yet', async () => {
    const wsCollection = { items: [{ name: 'Socket', type: 'ws-request', pathname: '/c/ws.bru' }], root: {} };
    const flows = [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [{ itemName: 'Socket' }] }];

    await expect(
      resolveFlows({ flows, collection: wsCollection, envVariables: {}, runtimeVariables: {}, processEnvVars: {} })
    ).rejects.toThrow(/doesn't support "ws-request"/);
  });
});

// bruno-app's buildK6FlowRequest attaches the same two fields. They decide the endpoint's identity
// in the generated script and the limit scoped to it, so a step resolved without them here would
// have `bru perf` group and enforce under "step 1" while the panel used the request's name — the
// same flow file behaving differently in CI than on screen.
describe('resolveFlows — fields the generated script identifies an endpoint by', () => {
  const collection = {
    pathname: '/c',
    items: [
      {
        name: 'List groups',
        type: 'http-request',
        pathname: '/c/list.bru',
        request: { method: 'GET', url: 'https://api.example.com/list', headers: [], auth: { mode: 'none' }, body: { mode: 'none' }, script: {}, vars: {} }
      }
    ],
    root: {}
  };

  const resolveWith = (step) =>
    resolveFlows({
      flows: [{ uid: 'f1', name: 'Reads', weightPercent: 100, steps: [step] }],
      collection,
      envVariables: {},
      runtimeVariables: {},
      processEnvVars: {}
    });

  it('carries the request name through as the step name', async () => {
    const resolved = await resolveWith({ itemName: 'List groups', extractVars: [] });

    expect(resolved[0].steps[0].name).toBe('List groups');
  });

  it('carries the step\'s declared limits through', async () => {
    const resolved = await resolveWith({
      itemName: 'List groups',
      extractVars: [],
      thresholds: { p95Ms: 200, maxErrorRate: 0.01 }
    });

    expect(resolved[0].steps[0].thresholds).toEqual({ p95Ms: 200, maxErrorRate: 0.01 });
  });

  it('leaves the limits absent for a step that declares none', async () => {
    const resolved = await resolveWith({ itemName: 'List groups', extractVars: [] });

    expect(resolved[0].steps[0].thresholds).toBeUndefined();
  });

  it('carries the step\'s declared assertions through', async () => {
    const assertions = [{ kind: 'status', expected: 200 }, { kind: 'body', path: 'data.id', operator: 'exists' }];
    const resolved = await resolveWith({ itemName: 'List groups', extractVars: [], assertions });

    expect(resolved[0].steps[0].assertions).toEqual(assertions);
  });

  it('leaves the assertions absent for a step that declares none', async () => {
    const resolved = await resolveWith({ itemName: 'List groups', extractVars: [] });

    expect(resolved[0].steps[0].assertions).toBeUndefined();
  });
});

describe('resolveFlows — deferred names vs environment variables', () => {
  const collection = {
    pathname: '/c',
    items: [
      {
        name: 'List',
        type: 'http-request',
        pathname: '/c/list.bru',
        request: { method: 'POST', url: 'https://api.example.com/list', headers: [], auth: { mode: 'none' }, body: { mode: 'none' }, script: {}, vars: {} }
      },
      {
        name: 'Status',
        type: 'http-request',
        pathname: '/c/status.bru',
        request: {
          method: 'POST',
          url: 'https://api.example.com/status',
          headers: [],
          auth: { mode: 'none' },
          body: { mode: 'json', json: '{"workflow_id":"{{workflow_id}}"}' },
          script: {},
          vars: {}
        }
      }
    ],
    root: {}
  };

  const flows = [
    {
      uid: 'f1',
      name: 'Plan detail',
      weightPercent: 100,
      steps: [
        { itemName: 'List', extractVars: [{ name: 'workflow_id', source: 'body', path: 'data.0.workflow_id' }] },
        { itemName: 'Status', extractVars: [] }
      ]
    }
  ];

  // An extract var routinely shares its name with an environment placeholder. Interpolating the
  // environment value first would erase the {{token}}, and the step would send the placeholder
  // (usually empty) instead of the value captured from the previous response.
  it('defers an extract var whose name collides with an environment variable', async () => {
    const resolved = await resolveFlows({
      flows,
      collection,
      envVariables: { workflow_id: '' },
      runtimeVariables: {},
      processEnvVars: {}
    });

    expect(resolved[0].steps[1].bodyTextSegments).toEqual(
      expect.arrayContaining([{ varName: 'workflow_id' }])
    );
  });

  it('still resolves environment variables that are not deferred', async () => {
    const withUrlVar = {
      ...collection,
      items: collection.items.map((item) =>
        item.name === 'Status' ? { ...item, request: { ...item.request, url: '{{baseUrl}}/status' } } : item
      )
    };

    const resolved = await resolveFlows({
      flows,
      collection: withUrlVar,
      envVariables: { workflow_id: '', baseUrl: 'https://resolved.example.com' },
      runtimeVariables: {},
      processEnvVars: {}
    });

    expect(resolved[0].steps[1].urlSegments).toEqual([{ literal: 'https://resolved.example.com/status' }]);
  });
});

describe('compareToBaseline', () => {
  const context = { environmentName: 'staging', targets: ['api.example.com'] };
  const current = (p95Ms, errorRate = 0) => ({ summary: { p95Ms, errorRate }, context });
  const baselineFile = (summary, overrides = {}) =>
    writeTempJson('base.json', { startedAt: 1700000000000, context, summary, ...overrides });

  it('passes a run within the tolerance', () => {
    const result = compareToBaseline({
      baselinePath: baselineFile({ p95Ms: 100, errorRate: 0 }),
      current: current(105),
      tolerance: 0.1
    });

    expect(result.regressed).toBe(false);
    expect(result.p95Delta).toBeCloseTo(0.05);
  });

  it('fails a run slower than the tolerance allows', () => {
    const result = compareToBaseline({
      baselinePath: baselineFile({ p95Ms: 100, errorRate: 0 }),
      current: current(140),
      tolerance: 0.1
    });

    expect(result.regressed).toBe(true);
  });

  it('passes a run that got faster', () => {
    expect(compareToBaseline({
      baselinePath: baselineFile({ p95Ms: 100, errorRate: 0 }),
      current: current(60),
      tolerance: 0.1
    }).regressed).toBe(false);
  });

  // A healthy baseline records zero errors, and there is no ratio between zero and anything — gating on
  // one would report a run going from 0% to 5% as incomparable and pass it. The absolute limit in
  // maxErrorRate is what covers this, and k6 enforces it on the run directly.
  it('reports the error rate in percentage points, from a baseline of zero too', () => {
    const result = compareToBaseline({
      baselinePath: baselineFile({ p95Ms: 100, errorRate: 0 }),
      current: current(100, 0.05),
      tolerance: 0.1
    });

    expect(result.errorRatePoints).toBeCloseTo(0.05);
    expect(result.regressed).toBe(false);
  });

  // Passing silently would leave a pipeline reporting a green gate that never ran, which is worse than
  // having no gate at all.
  it('refuses a baseline that measured a different environment', () => {
    const path = baselineFile({ p95Ms: 100, errorRate: 0 }, { context: { ...context, environmentName: 'production' } });

    expect(() => compareToBaseline({ baselinePath: path, current: current(100), tolerance: 0.1 }))
      .toThrow(/measured a different environment or different hosts/);
  });

  it('refuses a baseline that reached different hosts', () => {
    const path = baselineFile({ p95Ms: 100, errorRate: 0 }, { context: { ...context, targets: ['other.example.com'] } });

    expect(() => compareToBaseline({ baselinePath: path, current: current(100), tolerance: 0.1 }))
      .toThrow(/different environment or different hosts/);
  });

  it('names a missing baseline rather than failing obscurely', () => {
    expect(() => compareToBaseline({ baselinePath: '/nope/base.json', current: current(100), tolerance: 0.1 }))
      .toThrow(/Baseline file not found/);
  });

  it('says what a file holding no summary is missing', () => {
    const path = writeTempJson('empty.json', { context });

    expect(() => compareToBaseline({ baselinePath: path, current: current(100), tolerance: 0.1 }))
      .toThrow(/holds no run summary/);
  });

  it('reports a malformed baseline with the parser message', () => {
    const path = writeTempJson('broken.json', '{ not json');

    expect(() => compareToBaseline({ baselinePath: path, current: current(100), tolerance: 0.1 }))
      .toThrow(/not valid JSON/);
  });
});
