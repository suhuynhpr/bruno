const { summarizeFailures } = require('./failures');

const failed = (tags) => ({ metric: 'http_req_failed', value: 1, tags });
const passed = (tags) => ({ metric: 'http_req_failed', value: 0, tags });

// Tag shapes copied from real `k6 run --out json=-` output.
const UNAUTHORIZED = { status: '401', error_code: '1401', method: 'POST', name: 'https://api/x/list' };
const NO_HOST = { status: '0', error: 'lookup: no such host', error_code: '1101', method: 'GET', name: 'https://nope/x' };

describe('summarizeFailures', () => {
  it('returns nothing when no request failed', () => {
    expect(summarizeFailures([passed(UNAUTHORIZED), { metric: 'http_req_duration', value: 12 }])).toEqual([]);
  });

  it('counts failures per reason', () => {
    const result = summarizeFailures([failed(UNAUTHORIZED), failed(UNAUTHORIZED), failed(NO_HOST)]);

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual(expect.objectContaining({ status: 401, count: 2, reason: 'HTTP 401 Unauthorized' }));
    expect(result[1]).toEqual(expect.objectContaining({ status: 0, count: 1, reason: 'lookup: no such host' }));
  });

  it('orders reasons by count so the dominant failure reads first', () => {
    const result = summarizeFailures([failed(NO_HOST), failed(UNAUTHORIZED), failed(NO_HOST), failed(NO_HOST)]);

    expect(result.map((r) => r.count)).toEqual([3, 1]);
  });

  // A transport failure has no status worth showing; its `error` string is the whole story.
  it('prefers the transport error over the status when both are present', () => {
    expect(summarizeFailures([failed(NO_HOST)])[0].reason).toBe('lookup: no such host');
  });

  it('falls back to the bare code for a status it has no name for', () => {
    expect(summarizeFailures([failed({ status: '418', method: 'GET', name: 'https://api/t' })])[0].reason).toBe('HTTP 418');
  });

  it('breaks a reason down by endpoint, ordered by count', () => {
    const result = summarizeFailures([
      failed({ ...UNAUTHORIZED, name: 'https://api/a' }),
      failed({ ...UNAUTHORIZED, name: 'https://api/b' }),
      failed({ ...UNAUTHORIZED, name: 'https://api/b' })
    ]);

    expect(result[0].endpoints).toEqual([
      { method: 'POST', endpoint: 'https://api/b', count: 2 },
      { method: 'POST', endpoint: 'https://api/a', count: 1 }
    ]);
  });

  it('caps the endpoint list so one reason cannot flood the report', () => {
    const points = Array.from({ length: 12 }, (_, index) =>
      failed({ ...UNAUTHORIZED, name: `https://api/${index}` })
    );

    expect(summarizeFailures(points)[0].endpoints).toHaveLength(5);
    expect(summarizeFailures(points)[0].count).toBe(12);
  });

  it('ignores points from other metrics and tolerates missing tags', () => {
    const result = summarizeFailures([
      { metric: 'http_reqs', value: 1, tags: { status: '500' } },
      { metric: 'http_req_failed', value: 1 }
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].count).toBe(1);
  });
});

describe('accumulating failures instead of sampling them', () => {
  const { createFailureAccumulator, recordFailurePoint, accumulatedFailures, mergeFailureAccumulators } = require('./failures');

  // The defect this replaces: the app counted failures from a 500-point buffer, so a long run
  // reported the failures of its last few hundred requests as the run's total.
  it('counts every failure however long the run is', () => {
    const accumulator = createFailureAccumulator();
    for (let i = 0; i < 5000; i++) recordFailurePoint(accumulator, failed(UNAUTHORIZED));

    expect(accumulatedFailures(accumulator)[0].count).toBe(5000);
  });

  it('stays bounded — one entry per reason, capped endpoints per reason', () => {
    const accumulator = createFailureAccumulator();
    for (let i = 0; i < 200; i++) recordFailurePoint(accumulator, failed({ ...UNAUTHORIZED, name: `https://api/${i}` }));

    const [reason] = accumulatedFailures(accumulator);
    expect(Object.keys(accumulator.byReason)).toHaveLength(1);
    expect(reason.endpoints).toHaveLength(5);
    expect(reason.count).toBe(200);
  });

  it('agrees with summarizeFailures, which shares the same grouping', () => {
    const points = [failed(UNAUTHORIZED), failed(NO_HOST), failed(UNAUTHORIZED)];
    const accumulator = createFailureAccumulator();
    points.forEach((point) => recordFailurePoint(accumulator, point));

    expect(accumulatedFailures(accumulator)).toEqual(summarizeFailures(points));
  });

  it('merges per-flow accumulators without double-counting endpoints', () => {
    const a = createFailureAccumulator();
    const b = createFailureAccumulator();
    recordFailurePoint(a, failed(UNAUTHORIZED));
    recordFailurePoint(b, failed(UNAUTHORIZED));
    recordFailurePoint(b, failed(NO_HOST));

    const merged = accumulatedFailures(mergeFailureAccumulators([a, b]));
    expect(merged[0]).toEqual(expect.objectContaining({ count: 2, status: 401 }));
    expect(merged[0].endpoints).toEqual([{ method: 'POST', endpoint: 'https://api/x/list', count: 2 }]);
    expect(merged[1].count).toBe(1);
  });
});
