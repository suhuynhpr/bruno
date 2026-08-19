import reducer, {
  setK6Availability,
  setPerfTestConfig,
  perfTestStarted,
  perfTestFailedToStart,
  perfTestCancelling,
  perfTestMetricsReceived,
  perfTestFinished,
  perfTestReset,
  setHtmlReportEnabled,
  perfTestBaselineLoaded
} from './perfTest';

describe('perfTest reducer', () => {
  it('stores k6 availability', () => {
    const availability = { available: true, path: '/usr/local/bin/k6', version: 'k6 v0.49.0' };
    const state = reducer(undefined, setK6Availability(availability));
    expect(state.k6Availability).toEqual(availability);
  });

  it('merges partial config updates without dropping other fields', () => {
    const state = reducer(undefined, setPerfTestConfig({ vus: 50 }));
    expect(state.config).toEqual(expect.objectContaining({ vus: 50, durationSeconds: 30, rampUpSeconds: 5 }));
  });

  it('resets metrics and error when a test starts', () => {
    let state = reducer(undefined, perfTestMetricsReceived({ testUid: 'stale', points: [{ metric: 'http_reqs', value: 1 }] }));
    state = reducer(state, perfTestStarted({ testUid: 'test-1' }));
    expect(state.status).toBe('running');
    expect(state.testUid).toBe('test-1');
    expect(state.metrics).toEqual([]);
    expect(state.error).toBeNull();
  });

  it('ignores metric points for a test that is not the active one', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestMetricsReceived({ testUid: 'stale-test', points: [{ metric: 'http_reqs', value: 1 }] }));
    expect(state.metrics).toEqual([]);
  });

  it('appends metric points for the active test', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    const point = { metric: 'http_req_duration', value: 120 };
    state = reducer(state, perfTestMetricsReceived({ testUid: 'test-1', points: [point] }));
    expect(state.metrics).toEqual([point]);
  });

  it('caps accumulated metrics at the retention limit', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    for (let i = 0; i < 550; i++) {
      state = reducer(state, perfTestMetricsReceived({ testUid: 'test-1', points: [{ metric: 'http_reqs', value: i }] }));
    }
    expect(state.metrics.length).toBe(500);
    expect(state.metrics[state.metrics.length - 1].value).toBe(549);
  });

  it('marks the test done when finished without an error', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestFinished({ testUid: 'test-1', error: null }));
    expect(state.status).toBe('done');
    expect(state.error).toBeNull();
  });

  it('marks the test errored when finished with an error message', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestFinished({ testUid: 'test-1', error: 'k6 exited with code 1' }));
    expect(state.status).toBe('error');
    expect(state.error).toBe('k6 exited with code 1');
  });

  it('ignores a finished event for a stale test id', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestFinished({ testUid: 'stale-test', error: null }));
    expect(state.status).toBe('running');
  });

  it('resets to idle state', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestReset());
    expect(state.status).toBe('idle');
    expect(state.testUid).toBeNull();
    expect(state.metrics).toEqual([]);
  });

  it('goes straight to an error state when the request fails to build', () => {
    const state = reducer(undefined, perfTestFailedToStart({ error: 'unsupported auth mode' }));
    expect(state.status).toBe('error');
    expect(state.testUid).toBeNull();
    expect(state.error).toBe('unsupported auth mode');
  });

  it('marks the test as cancelling only while it is running', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestCancelling());
    expect(state.status).toBe('cancelling');
  });

  it('ignores a cancelling request when no test is running', () => {
    const state = reducer(undefined, perfTestCancelling());
    expect(state.status).toBe('idle');
  });

  it('marks the test as cancelled, not errored, when the run was user-cancelled', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestCancelling());
    state = reducer(state, perfTestFinished({ testUid: 'test-1', cancelled: true, error: null }));
    expect(state.status).toBe('cancelled');
    expect(state.error).toBeNull();
  });
});

describe('HTML report', () => {
  it('is off until asked for', () => {
    expect(reducer(undefined, setPerfTestConfig({})).htmlReport).toBe(false);
  });

  it('remembers the choice for the next run', () => {
    expect(reducer(undefined, setHtmlReportEnabled({ enabled: true })).htmlReport).toBe(true);
  });

  it('holds the path k6 wrote the report to once the run finished', () => {
    const started = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    const finished = reducer(started, perfTestFinished({ testUid: 'test-1', reportPath: '/tmp/report.html' }));

    expect(finished.reportPath).toBe('/tmp/report.html');
  });

  // k6 declines to write a report for a run too short to aggregate, so a path is not guaranteed just
  // because one was asked for.
  it('holds no path when the run produced no report', () => {
    const started = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));

    expect(reducer(started, perfTestFinished({ testUid: 'test-1' })).reportPath).toBeNull();
  });

  it('drops the previous run\'s report when a new run starts', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestFinished({ testUid: 'test-1', reportPath: '/tmp/report.html' }));
    state = reducer(state, perfTestStarted({ testUid: 'test-2' }));

    expect(state.reportPath).toBeNull();
  });
});

describe('run context', () => {
  const CONTEXT = { environmentName: 'prod', targets: ['api.example.com'], git: { commit: 'a1b2c3d', branch: 'main', dirty: true } };

  // Captured when the run starts rather than when it finishes: the environment can be switched while the
  // run is still going, and the record has to describe the run that happened.
  it('holds what the run was pointed at from the moment it starts', () => {
    expect(reducer(undefined, perfTestStarted({ testUid: 'test-1', context: CONTEXT })).context).toEqual(CONTEXT);
  });

  it('drops the previous run\'s context when a new run starts without one', () => {
    let state = reducer(undefined, perfTestStarted({ testUid: 'test-1', context: CONTEXT }));
    state = reducer(state, perfTestStarted({ testUid: 'test-2' }));

    expect(state.context).toBeNull();
  });
});

describe('baseline', () => {
  const RUN = { runUid: 'r1', startedAt: 1000, summary: { p95Ms: 100 } };

  it('holds no baseline until one is pinned', () => {
    expect(reducer(undefined, perfTestBaselineLoaded({})).baseline).toBeNull();
  });

  it('holds the pinned run whole, so it survives history being trimmed', () => {
    expect(reducer(undefined, perfTestBaselineLoaded({ baseline: RUN })).baseline).toEqual(RUN);
  });

  it('keeps the baseline across a run, which does not change what it is measured against', () => {
    let state = reducer(undefined, perfTestBaselineLoaded({ baseline: RUN }));
    state = reducer(state, perfTestStarted({ testUid: 'test-1' }));
    state = reducer(state, perfTestFinished({ testUid: 'test-1' }));

    expect(state.baseline).toEqual(RUN);
  });
});
