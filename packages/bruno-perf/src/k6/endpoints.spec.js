const { nameTagFor, endpointLimits, endpointThresholdEntries } = require('./endpoints');

const step = (overrides = {}) => ({ name: 'Get users', ...overrides });
const flow = (steps) => ({ uid: 'f1', name: 'Reads', weightPercent: 100, steps });

describe('nameTagFor', () => {
  it('uses the step name', () => {
    expect(nameTagFor(step(), 0)).toBe('Get users');
  });

  it('falls back to the step position when the step has no name', () => {
    expect(nameTagFor({}, 2)).toBe('step 3');
  });

  // The panel derives a limit's endpoint from the authored flows, where the request's name lives
  // under `itemName`; the script is built from resolved steps, where it lives under `name`. Reading
  // only one would have the limit enforced against "step 1" on one side and the request name on the
  // other, so a declared limit silently applied to nothing.
  it('reads the authored step\'s itemName as the same identity as a resolved step\'s name', () => {
    expect(nameTagFor({ itemName: 'Get users' }, 0)).toBe('Get users');
    expect(nameTagFor({ name: 'Get users' }, 0)).toBe(nameTagFor({ itemName: 'Get users' }, 0));
  });

  it('strips the characters that would make a threshold selector malformed', () => {
    // k6 rejects the entire options object — the run never starts — when a tag expression such as
    // `http_req_duration{name:a}b}` cannot be parsed, so these can never reach the tag.
    expect(nameTagFor(step({ name: 'weird}name' }), 0)).toBe('weird name');
    expect(nameTagFor(step({ name: 'comma,name' }), 0)).toBe('comma name');
    expect(nameTagFor(step({ name: 'brace{name' }), 0)).toBe('brace name');
  });

  it('leaves spaces and colons alone, which k6 accepts', () => {
    expect(nameTagFor(step({ name: 'GET /v1/users: list' }), 0)).toBe('GET /v1/users: list');
  });

  it('falls back rather than yielding an empty tag when a name is only structural characters', () => {
    expect(nameTagFor(step({ name: '{},' }), 0)).toBe('step 1');
  });
});

describe('endpointLimits', () => {
  it('is empty when no step declares a limit', () => {
    expect(endpointLimits([flow([step()])])).toEqual({});
  });

  it('keys a declared limit by the step\'s name tag', () => {
    const limits = endpointLimits([flow([step({ thresholds: { p95Ms: 200, maxErrorRate: 0.01 } })])]);

    expect(limits).toEqual({ 'Get users': { p95Ms: 200, maxErrorRate: 0.01 } });
  });

  it('keeps the two limits independent, so a step may bound only one', () => {
    const limits = endpointLimits([flow([step({ thresholds: { p95Ms: 200 } })])]);

    expect(limits['Get users']).toEqual({ p95Ms: 200 });
  });

  it('ignores a cleared or nonsensical limit rather than enforcing it', () => {
    const limits = endpointLimits([
      flow([step({ thresholds: { p95Ms: 0, maxErrorRate: Number.NaN } })])
    ]);

    expect(limits['Get users']).toEqual({});
  });

  it('takes the strictest limit when two flows disagree about the same endpoint', () => {
    // The tag is the endpoint identity, so these are one endpoint with two declarations. Letting
    // flow order decide would make the enforced limit depend on how the file happens to be ordered.
    const limits = endpointLimits([
      flow([step({ thresholds: { p95Ms: 800, maxErrorRate: 0.05 } })]),
      { uid: 'f2', name: 'Writes', weightPercent: 0, steps: [step({ thresholds: { p95Ms: 300, maxErrorRate: 0.01 } })] }
    ]);

    expect(limits['Get users']).toEqual({ p95Ms: 300, maxErrorRate: 0.01 });
  });

  it('aggregates under the sanitized tag, so a limit matches the tag the script writes', () => {
    const limits = endpointLimits([flow([step({ name: 'a}b', thresholds: { p95Ms: 100 } })])]);

    expect(Object.keys(limits)).toEqual(['a b']);
  });
});

describe('endpointThresholdEntries', () => {
  it('expresses each limit as a tag-scoped k6 threshold', () => {
    const entries = endpointThresholdEntries([flow([step({ thresholds: { p95Ms: 200, maxErrorRate: 0.01 } })])]);

    expect(entries).toEqual({
      'http_req_duration{name:Get users}': ['p(95)<200'],
      'http_req_failed{name:Get users}': ['rate<0.01']
    });
  });

  it('emits nothing for an endpoint with no declared limit', () => {
    expect(endpointThresholdEntries([flow([step()])])).toEqual({});
  });

  it('emits only the limit that was declared', () => {
    const entries = endpointThresholdEntries([flow([step({ thresholds: { maxErrorRate: 0 } })])]);

    expect(entries).toEqual({ 'http_req_failed{name:Get users}': ['rate<0'] });
  });
});

describe('endpointThresholdEntries — assertion budgets', () => {
  const withAssertion = (thresholds) => [
    {
      name: 'Checkout',
      steps: [{ itemName: 'Pay', assertions: [{ kind: 'status', expected: 200 }], thresholds }]
    }
  ];

  // Every step emits the built-in 5xx check, so thresholding `checks` for endpoints that declared
  // nothing would change the verdict of every test that already exists.
  it('thresholds checks only for an endpoint that declares an assertion', () => {
    const entries = endpointThresholdEntries(
      [{ name: 'Browse', steps: [{ itemName: 'Search' }, { itemName: 'Pay', assertions: [{ kind: 'status', expected: 200 }] }] }],
      { maxErrorRate: 0.01 }
    );

    expect(entries['checks{name:Pay}']).toEqual(['rate>0.99']);
    expect(entries['checks{name:Search}']).toBeUndefined();
  });

  // A failing assertion is a request not working, so it is held to the error budget the run already
  // declares rather than to a second number that has to be kept in step with the first.
  it('holds assertions to the run\'s error budget', () => {
    expect(endpointThresholdEntries(withAssertion(), { maxErrorRate: 0.05 })['checks{name:Pay}']).toEqual(['rate>0.95']);
  });

  it('prefers the endpoint\'s own budget, which is the stricter promise it made', () => {
    const entries = endpointThresholdEntries(withAssertion({ maxErrorRate: 0 }), { maxErrorRate: 0.05 });
    // `rate>1` is unsatisfiable — written that way a run would fail with every check passing.
    expect(entries['checks{name:Pay}']).toEqual(['rate>=1']);
  });

  it('omits the entry when no budget is known, rather than inventing one', () => {
    expect(endpointThresholdEntries(withAssertion())['checks{name:Pay}']).toBeUndefined();
  });
});
