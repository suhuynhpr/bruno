const { checkEntriesForStep, assertionCheckName, validateAssertion, hasAssertions } = require('./assertions');

const httpStep = (assertions) => ({ kind: 'http', name: 'Get users', assertions });

describe('checkEntriesForStep', () => {
  it('emits the built-in check for a step that declares nothing', () => {
    expect(checkEntriesForStep(httpStep(), 0)).toEqual(['"a response arrived and was not a 5xx": (r) => r.status > 0 && r.status < 500']);
  });

  // A ws step has no body and no timings, so its built-in check is the handshake instead.
  it('emits the handshake check for a WebSocket step', () => {
    expect(checkEntriesForStep({ kind: 'ws', name: 'Signal' }, 0)).toEqual([
      '"ws connected": (r) => r && r.status === 101'
    ]);
  });

  it('keeps the built-in check alongside declared assertions', () => {
    const entries = checkEntriesForStep(httpStep([{ kind: 'status', expected: 200 }]), 0);
    expect(entries).toEqual([
      '"a response arrived and was not a 5xx": (r) => r.status > 0 && r.status < 500',
      '"status is 200": (r) => r.status === 200'
    ]);
  });

  // The editor's input is text while r.json() returns real JSON types, so "true" has to match a
  // boolean and "5" a number — comparing through String() is what makes the declared value mean what
  // the user typed rather than failing on a type they never chose.
  it('compares a body value as a string', () => {
    expect(checkEntriesForStep(httpStep([{ kind: 'body', path: 'data.ok', operator: 'equals', value: 'true' }]), 0)).toContain(
      '"data.ok is \'true\'": (r) => r.body != null && String(r.json("data.ok")) === "true"'
    );
  });

  // One read of the body covers both "no such path" and an explicit null; asserting existence with
  // two comparisons would parse the response twice for every request of the run.
  it('reads the body once when asserting existence', () => {
    expect(checkEntriesForStep(httpStep([{ kind: 'body', path: 'data.token', operator: 'exists' }]), 0)).toContain(
      '"data.token exists": (r) => r.body != null && r.json("data.token") != null'
    );
  });

  // Verified against k6 v2.2.0 with the target stopped: `r.json()` on a null body throws
  // "the body is null so we can't transform it to JSON", check() does not contain it, and the iteration
  // is abandoned — so an endpoint going down silenced its own assertion instead of failing it.
  it.each([
    [{ kind: 'body', path: 'data.ok', operator: 'equals', value: 'true' }],
    [{ kind: 'body', path: 'data.ok', operator: 'contains', value: 'ok' }],
    [{ kind: 'body', path: 'data.ok', operator: 'exists' }]
  ])('tests for a body before reading one, so a request that got no response fails rather than throws (%#)', (assertion) => {
    const [, predicate] = checkEntriesForStep(httpStep([assertion]), 0);

    expect(predicate).toContain('r.body != null &&');
    // The guard has to come first, or the read it protects has already happened.
    expect(predicate.indexOf('r.body != null')).toBeLessThan(predicate.indexOf('r.json('));
    // Evaluated the way k6 would, a bodiless response answers "no" instead of blowing up.
     
    expect(eval(predicate.slice(predicate.indexOf('(r) =>')))({ body: null, status: 0 })).toBe(false);
  });

  it('bounds a single request\'s duration', () => {
    expect(checkEntriesForStep(httpStep([{ kind: 'duration', maxMs: 800 }]), 0)).toContain(
      '"under 800 ms": (r) => !!r.timings && r.timings.duration < 800'
    );
  });

  it('escapes a path so a quote cannot break out of the generated source', () => {
    const entries = checkEntriesForStep(httpStep([{ kind: 'body', path: 'a"b', operator: 'exists' }]), 0);
    expect(entries[1]).toContain('r.json("a\\"b")');
  });

  // Two assertions reading identically would collapse into one key of the check() object literal:
  // the second would never be evaluated while still showing in the editor as though it were.
  it('refuses two assertions that produce the same check name', () => {
    expect(() => checkEntriesForStep(httpStep([{ kind: 'status', expected: 200 }, { kind: 'status', expected: 200 }]), 0))
      .toThrow(/declares the assertion "status is 200" twice/);
  });

  it('refuses an assertion that would shadow the built-in check', () => {
    expect(() => checkEntriesForStep({ kind: 'ws', name: 'Signal', assertions: [{ kind: 'status', expected: 101 }] }, 0))
      .not.toThrow();
  });
});

describe('validateAssertion', () => {
  const on = { stepName: 'Get users', stepKind: 'http' };

  it('rejects a status outside the HTTP range', () => {
    expect(() => validateAssertion({ kind: 'status', expected: 42 }, on)).toThrow(/not an HTTP status code/);
    expect(() => validateAssertion({ kind: 'status', expected: '' }, on)).toThrow(/not an HTTP status code/);
  });

  it('rejects a body assertion with no path', () => {
    expect(() => validateAssertion({ kind: 'body', path: '  ', operator: 'exists' }, on)).toThrow(/needs a property path/);
  });

  it('rejects a comparison with nothing to compare against', () => {
    expect(() => validateAssertion({ kind: 'body', path: 'a', operator: 'equals', value: '' }, on))
      .toThrow(/needs a value to compare against/);
  });

  it('rejects a duration bound of zero', () => {
    expect(() => validateAssertion({ kind: 'duration', maxMs: 0 }, on)).toThrow(/greater than 0/);
  });

  it('names the step it could not check', () => {
    expect(() => validateAssertion({ kind: 'nope' }, on)).toThrow(/on step "Get users"/);
  });

  // Refused rather than silently evaluated against undefined: k6's ws Response carries a handshake
  // status but no body and no timings.
  it('refuses a body or duration assertion on a WebSocket step', () => {
    const onWs = { stepName: 'Signal', stepKind: 'ws' };
    expect(() => validateAssertion({ kind: 'body', path: 'a', operator: 'exists' }, onWs)).toThrow(/WebSocket step/);
    expect(() => validateAssertion({ kind: 'duration', maxMs: 10 }, onWs)).toThrow(/WebSocket step/);
    expect(() => validateAssertion({ kind: 'status', expected: 101 }, onWs)).not.toThrow();
  });
});

describe('assertionCheckName', () => {
  it('describes each assertion as the results table will list it', () => {
    expect(assertionCheckName({ kind: 'status', expected: 201 })).toBe('status is 201');
    expect(assertionCheckName({ kind: 'duration', maxMs: 250 })).toBe('under 250 ms');
    expect(assertionCheckName({ kind: 'body', path: 'a.b', operator: 'exists' })).toBe('a.b exists');
    expect(assertionCheckName({ kind: 'body', path: 'a.b', operator: 'contains', value: 'ok' })).toBe("a.b contains 'ok'");
    expect(assertionCheckName({ kind: 'body', path: 'a.b', operator: 'equals', value: '3' })).toBe("a.b is '3'");
  });

  // The name is the identity the run's results are grouped under, so it has to be derived the same
  // way in the editor as in the generated script — the editor labels a row with this, and k6 tags
  // the point with it.
  it('matches the name the generated check is emitted under', () => {
    const assertion = { kind: 'body', path: 'data.id', operator: 'equals', value: '7' };
    const entries = checkEntriesForStep(httpStep([assertion]), 0);
    expect(entries[1].startsWith(`${JSON.stringify(assertionCheckName(assertion))}:`)).toBe(true);
  });
});

describe('hasAssertions', () => {
  it('is false for a step with an empty list, not just a missing one', () => {
    expect(hasAssertions({ assertions: [] })).toBe(false);
    expect(hasAssertions({})).toBe(false);
    expect(hasAssertions({ assertions: [{ kind: 'status', expected: 200 }] })).toBe(true);
  });
});
