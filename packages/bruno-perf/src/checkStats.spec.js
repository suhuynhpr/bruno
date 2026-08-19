const { createCheckStats, recordCheckPoint, mergeCheckStats, checkSummaries } = require('./checkStats');

const checkPoint = (check, endpoint, value) => ({ metric: 'checks', value, tags: { check, name: endpoint } });

describe('recordCheckPoint', () => {
  it('counts a pass and a failure of the same assertion separately', () => {
    const stats = createCheckStats();
    recordCheckPoint(stats, checkPoint('status is 200', 'Login', 1));
    recordCheckPoint(stats, checkPoint('status is 200', 'Login', 1));
    recordCheckPoint(stats, checkPoint('status is 200', 'Login', 0));

    expect(stats.Login['status is 200']).toEqual({ passed: 2, failed: 1 });
  });

  // The same assertion text on two endpoints is two different promises; folded together, a table
  // would report one endpoint's failures against the other's name.
  it('keeps the same assertion on two endpoints apart', () => {
    const stats = createCheckStats();
    recordCheckPoint(stats, checkPoint('status is 200', 'Login', 1));
    recordCheckPoint(stats, checkPoint('status is 200', 'Search', 0));

    expect(stats.Login['status is 200']).toEqual({ passed: 1, failed: 0 });
    expect(stats.Search['status is 200']).toEqual({ passed: 0, failed: 1 });
  });

  it('ignores every other metric', () => {
    const stats = createCheckStats();
    recordCheckPoint(stats, { metric: 'http_req_duration', value: 120, tags: { name: 'Login' } });
    recordCheckPoint(stats, { metric: 'checks', value: 1, tags: { name: 'Login' } });

    expect(stats).toEqual({});
  });
});

describe('mergeCheckStats', () => {
  it('sums the same assertion recorded by two flows', () => {
    const a = createCheckStats();
    const b = createCheckStats();
    recordCheckPoint(a, checkPoint('status is 200', 'Search', 1));
    recordCheckPoint(b, checkPoint('status is 200', 'Search', 0));
    recordCheckPoint(b, checkPoint('data.id exists', 'Search', 1));

    expect(mergeCheckStats([a, b])).toEqual({
      Search: {
        'status is 200': { passed: 1, failed: 1 },
        'data.id exists': { passed: 1, failed: 0 }
      }
    });
  });
});

describe('checkSummaries', () => {
  it('puts the assertion that failed most first', () => {
    const stats = createCheckStats();
    for (let i = 0; i < 5; i++) recordCheckPoint(stats, checkPoint('rarely fails', 'A', i === 0 ? 0 : 1));
    for (let i = 0; i < 5; i++) recordCheckPoint(stats, checkPoint('always fails', 'B', 0));
    recordCheckPoint(stats, checkPoint('never fails', 'C', 1));

    expect(checkSummaries(stats).map((row) => row.check)).toEqual(['always fails', 'rarely fails', 'never fails']);
  });

  it('reports the pass rate over the assertion\'s own evaluations', () => {
    const stats = createCheckStats();
    recordCheckPoint(stats, checkPoint('status is 200', 'A', 1));
    recordCheckPoint(stats, checkPoint('status is 200', 'A', 1));
    recordCheckPoint(stats, checkPoint('status is 200', 'A', 0));
    recordCheckPoint(stats, checkPoint('status is 200', 'A', 0));

    expect(checkSummaries(stats)).toEqual([
      { endpoint: 'A', check: 'status is 200', passed: 2, failed: 2, total: 4, passRate: 0.5 }
    ]);
  });

  it('is empty for a run that produced no checks', () => {
    expect(checkSummaries(createCheckStats())).toEqual([]);
    expect(checkSummaries(undefined)).toEqual([]);
  });
});
