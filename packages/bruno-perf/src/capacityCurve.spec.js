const { capacityCurvePoints } = require('./capacityCurve');

const run = ({ vus, p95Ms, errorRate = 0, startedAt, verdict = 'passed', targets = ['api.example.com'], loadModel = 'vus', requestCount = 100 }) => ({
  runUid: `run-${vus}-${startedAt}`,
  startedAt,
  verdict,
  config: { loadModel, vus, targetRate: 50, durationSeconds: 60, thresholds: { p95Ms: 500, maxErrorRate: 0.01 } },
  context: { environmentName: 'stg', targets },
  summary: { requestCount, p95Ms, errorRate }
});

describe('capacityCurvePoints', () => {
  it('produces one point per load level, ascending', () => {
    const points = capacityCurvePoints([
      run({ vus: 100, p95Ms: 3400, errorRate: 0.02, startedAt: 3 }),
      run({ vus: 10, p95Ms: 330, startedAt: 2 }),
      run({ vus: 50, p95Ms: 1300, startedAt: 1 })
    ]);

    expect(points.map((p) => [p.level, p.p95Ms])).toEqual([
      [10, 330],
      [50, 1300],
      [100, 3400]
    ]);
  });

  it('keeps only the newest run at each level', () => {
    const points = capacityCurvePoints([
      run({ vus: 10, p95Ms: 400, startedAt: 2 }),
      run({ vus: 10, p95Ms: 900, startedAt: 1 })
    ]);

    expect(points).toHaveLength(1);
    expect(points[0].p95Ms).toBe(400);
  });

  it('excludes runs against a different environment or host', () => {
    const points = capacityCurvePoints([
      run({ vus: 100, p95Ms: 3400, startedAt: 2 }),
      run({ vus: 10, p95Ms: 50, startedAt: 1, targets: ['other-host.example.com'] })
    ]);

    expect(points.map((p) => p.level)).toEqual([100]);
  });

  it('excludes cancelled runs, error runs, and runs that sent nothing', () => {
    const points = capacityCurvePoints([
      run({ vus: 100, p95Ms: 3400, startedAt: 4 }),
      run({ vus: 50, p95Ms: 0, startedAt: 3, verdict: 'cancelled' }),
      run({ vus: 25, p95Ms: 0, startedAt: 2, verdict: 'error' }),
      run({ vus: 10, p95Ms: 0, startedAt: 1, requestCount: 0 })
    ]);

    expect(points.map((p) => p.level)).toEqual([100]);
  });

  it('keeps only runs of the same load model as the newest run', () => {
    const points = capacityCurvePoints([
      run({ vus: 100, p95Ms: 3400, startedAt: 2 }),
      run({ vus: 10, p95Ms: 300, startedAt: 1, loadModel: 'rate' })
    ]);

    expect(points.map((p) => p.level)).toEqual([100]);
  });

  it('returns nothing for empty history', () => {
    expect(capacityCurvePoints([])).toEqual([]);
  });
});
