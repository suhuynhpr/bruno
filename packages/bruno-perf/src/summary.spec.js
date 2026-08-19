const { computeSummary } = require('./summary');
const { PHASE_FIELDS } = require('./phaseStats');

const ZERO_PHASE_MEANS = Object.fromEntries(PHASE_FIELDS.map((field) => [field, 0]));

describe('computeSummary — median and fastest request', () => {
  const durations = (values) => values.map((value) => ({ metric: 'http_req_duration', value }));

  it('reports the fastest request and the median', () => {
    const summary = computeSummary(durations([40, 10, 25, 90, 20]));

    expect(summary.minMs).toBe(10);
    expect(summary.p50Ms).toBe(25);
  });

  // The two paths feed the same tables, so a reading present in one and absent from the other shows as a
  // blank cell depending on which host produced the run.
  it('reports both on a run of one request', () => {
    const summary = computeSummary(durations([12]));

    expect(summary.minMs).toBe(12);
    expect(summary.p50Ms).toBe(12);
  });
});

describe('computeSummary', () => {
  it('returns zeroed values when no requests completed yet', () => {
    const summary = computeSummary([]);
    expect(summary).toEqual({
      requestCount: 0,
      avgMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      minMs: 0,
      maxMs: 0,
      errorRate: 0,
      peakConcurrentRequests: 0,
      requestsPerSecond: null,
      droppedIterations: 0,
      phaseMeans: ZERO_PHASE_MEANS
    });
  });

  it('computes request count, average, and max response time', () => {
    const metrics = [
      { metric: 'http_req_duration', value: 100 },
      { metric: 'http_req_duration', value: 200 },
      { metric: 'http_req_duration', value: 300 }
    ];
    const summary = computeSummary(metrics);
    expect(summary.requestCount).toBe(3);
    expect(summary.avgMs).toBe(200);
    expect(summary.maxMs).toBe(300);
  });

  it('computes error rate from the ratio of failed requests', () => {
    const metrics = [
      { metric: 'http_req_duration', value: 100 },
      { metric: 'http_req_duration', value: 100 },
      { metric: 'http_req_failed', value: 1 },
      { metric: 'http_req_failed', value: 0 }
    ];
    const summary = computeSummary(metrics);
    expect(summary.errorRate).toBe(0.5);
  });

  it('tracks the peak of the concurrent-requests (vus) metric', () => {
    const metrics = [
      { metric: 'http_req_duration', value: 100 },
      { metric: 'vus', value: 5 },
      { metric: 'vus', value: 12 },
      { metric: 'vus', value: 8 }
    ];
    const summary = computeSummary(metrics);
    expect(summary.peakConcurrentRequests).toBe(12);
  });

  it('reports zero peak concurrency when no vus points were received', () => {
    const summary = computeSummary([{ metric: 'http_req_duration', value: 100 }]);
    expect(summary.peakConcurrentRequests).toBe(0);
  });
});
