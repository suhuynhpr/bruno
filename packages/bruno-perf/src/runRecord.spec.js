const { buildRunRecord, compareRuns, isComparableTo, NO_REQUESTS_ERROR } = require('./runRecord');

const baseArgs = {
  runUid: 'run-1',
  startedAt: 1000,
  finishedAt: 4000,
  config: { loadModel: 'vus', vus: 10, targetRate: 50, durationSeconds: 30, stageMode: 'auto', thresholds: { p95Ms: 500 } },
  summary: { p95Ms: 120, errorRate: 0 },
  thresholdsFailed: false,
  cancelled: false,
  error: null
};

describe('buildRunRecord', () => {
  it('records a passing verdict and the elapsed duration', () => {
    const record = buildRunRecord(baseArgs);

    expect(record.verdict).toBe('passed');
    expect(record.durationMs).toBe(3000);
    expect(record.summary).toEqual({ p95Ms: 120, errorRate: 0 });
  });

  it('marks a threshold breach as failed', () => {
    expect(buildRunRecord({ ...baseArgs, thresholdsFailed: true }).verdict).toBe('failed');
  });

  it('marks a cancelled run as cancelled even if thresholds were breached', () => {
    expect(buildRunRecord({ ...baseArgs, cancelled: true, thresholdsFailed: true }).verdict).toBe('cancelled');
  });

  it('marks a runner failure as an error, distinct from a threshold failure', () => {
    const record = buildRunRecord({ ...baseArgs, error: 'k6 exited with code 1' });

    expect(record.verdict).toBe('error');
    expect(record.error).toBe('k6 exited with code 1');
  });

  it('keeps only the load-shaping config, not the whole request setup', () => {
    const record = buildRunRecord({ ...baseArgs, config: { ...baseArgs.config, dataFile: { path: '/secrets.csv' } } });

    expect(record.config).toEqual(baseArgs.config);
    expect(record.config.dataFile).toBeUndefined();
  });
});

describe('compareRuns', () => {
  const run = (p95Ms) => ({ summary: { p95Ms } });

  it('reports a positive fraction when the metric regressed', () => {
    expect(compareRuns(run(150), run(100), 'p95Ms')).toBeCloseTo(0.5);
  });

  it('reports a negative fraction when the metric improved', () => {
    expect(compareRuns(run(80), run(100), 'p95Ms')).toBeCloseTo(-0.2);
  });

  it('returns null when there is no previous run to compare against', () => {
    expect(compareRuns(run(100), undefined, 'p95Ms')).toBeNull();
  });

  it('returns null rather than dividing by a zero baseline', () => {
    expect(compareRuns(run(100), run(0), 'p95Ms')).toBeNull();
  });

  it('returns null when the metric is missing from either run', () => {
    expect(compareRuns(run(100), { summary: {} }, 'p95Ms')).toBeNull();
    expect(compareRuns({ summary: {} }, run(100), 'p95Ms')).toBeNull();
  });
});

describe('a run that sent no requests', () => {
  // k6 exits 0 when every iteration threw before its first request, so nothing else marks the run
  // as failed — the verdict has to come from the error the caller derives from an empty summary.
  it('records as an error, not a pass', () => {
    const record = buildRunRecord({
      runUid: 'r1',
      startedAt: 1000,
      finishedAt: 2000,
      config: {},
      summary: { requestCount: 0, p95Ms: 0, errorRate: 0 },
      thresholdsFailed: false,
      cancelled: false,
      error: NO_REQUESTS_ERROR
    });

    expect(record.verdict).toBe('error');
    expect(record.error).toMatch(/without sending a request/i);
  });

  it('names the unresolved-variable cause, since that is what an unselected environment leaves', () => {
    expect(NO_REQUESTS_ERROR).toMatch(/\{\{variable\}\}/);
    expect(NO_REQUESTS_ERROR).toMatch(/environment/i);
  });
});

describe('run context', () => {
  const baseRecord = {
    runUid: 'r1',
    startedAt: 1000,
    finishedAt: 2000,
    config: { loadModel: 'vus', vus: 10, durationSeconds: 30, thresholds: { p95Ms: 500, maxErrorRate: 0.01 } },
    summary: { p95Ms: 100 }
  };

  const withContext = (context, p95Ms = 100) =>
    buildRunRecord({ ...baseRecord, context, summary: { p95Ms } });

  it('keeps what the run was pointed at alongside how hard it pushed', () => {
    const context = { environmentName: 'staging', targets: ['api.staging.example.com'], git: { commit: 'a1b2c3d', branch: 'main', dirty: false } };

    expect(withContext(context).context).toEqual(context);
  });

  it('records no context rather than an empty one when none was captured', () => {
    expect(buildRunRecord(baseRecord).context).toBeNull();
  });
});

describe('isComparableTo', () => {
  const run = (context) => ({ context, summary: { p95Ms: 100 } });
  const staging = { environmentName: 'staging', targets: ['api.staging.example.com'] };

  it('compares two runs of the same environment and hosts', () => {
    expect(isComparableTo(run(staging), run({ ...staging }))).toBe(true);
  });

  // The whole point of keeping history is comparing across commits.
  it('ignores the commit', () => {
    expect(isComparableTo(
      run({ ...staging, git: { commit: 'aaaaaaa' } }),
      run({ ...staging, git: { commit: 'bbbbbbb' } })
    )).toBe(true);
  });

  it('refuses two runs of different environments', () => {
    expect(isComparableTo(run(staging), run({ ...staging, environmentName: 'prod' }))).toBe(false);
  });

  // The environment's name is not proof of what was tested — a hardcoded URL answers to no environment.
  it('refuses two runs that reached different hosts', () => {
    expect(isComparableTo(run(staging), run({ ...staging, targets: ['api.prod.example.com'] }))).toBe(false);
    expect(isComparableTo(run(staging), run({ ...staging, targets: [] }))).toBe(false);
  });

  it('treats no environment selected as its own context, not as a wildcard', () => {
    expect(isComparableTo(run({ ...staging, environmentName: null }), run(staging))).toBe(false);
    expect(isComparableTo(run({ ...staging, environmentName: null }), run({ ...staging, environmentName: null }))).toBe(true);
  });

  // Refusing every comparison against a record written before provenance was kept would empty the
  // history table's deltas on upgrade.
  it('compares against a record that predates the context', () => {
    expect(isComparableTo(run(staging), { summary: { p95Ms: 100 } })).toBe(true);
  });

  it('has nothing to compare a first run against', () => {
    expect(isComparableTo(run(staging), undefined)).toBe(false);
  });
});

describe('compareRuns across contexts', () => {
  const run = (environmentName, p95Ms) => ({
    context: { environmentName, targets: ['api.example.com'] },
    summary: { p95Ms }
  });

  it('reports the change between two runs of the same system', () => {
    expect(compareRuns(run('staging', 150), run('staging', 100), 'p95Ms')).toBeCloseTo(0.5);
  });

  // Gated here rather than at the call site, so there is no way to obtain a delta that spans two
  // environments — the number would describe the difference between two systems, not a regression.
  it('refuses a change between two different systems', () => {
    expect(compareRuns(run('prod', 150), run('staging', 100), 'p95Ms')).toBeNull();
  });
});
