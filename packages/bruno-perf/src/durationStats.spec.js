const {
  createDurationStats,
  recordMetricPoint,
  summaryFromStats,
  mergeDurationStats,
  bucketDistribution
} = require('./durationStats');
const { PHASE_FIELDS } = require('./phaseStats');

const ZERO_PHASE_MEANS = Object.fromEntries(PHASE_FIELDS.map((field) => [field, 0]));

const record = (points) => {
  const stats = createDurationStats();
  points.forEach((point) => recordMetricPoint(stats, point));
  return stats;
};

const duration = (value) => ({ metric: 'http_req_duration', value });
const failed = (value) => ({ metric: 'http_req_failed', value });
const dropped = (value) => ({ metric: 'dropped_iterations', value });
const at = (time, value) => ({ metric: 'http_req_duration', value, time });

describe('recordMetricPoint / summaryFromStats', () => {
  it('reports an empty run without dividing by zero', () => {
    expect(summaryFromStats(createDurationStats())).toEqual({
      requestCount: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, minMs: 0, maxMs: 0, errorRate: 0,
      peakConcurrentRequests: 0, requestsPerSecond: null, droppedIterations: 0, phaseMeans: ZERO_PHASE_MEANS
    });
  });

  it('counts every request, not just the ones a capped buffer would retain', () => {
    // The defect this replaces: a 500-point cap left ~167 of these visible.
    const stats = record(Array.from({ length: 5000 }, () => duration(100)));

    expect(summaryFromStats(stats).requestCount).toBe(5000);
  });

  it('tracks avg, max and error rate exactly', () => {
    const stats = record([duration(10), duration(20), duration(60), failed(1), failed(0), failed(0)]);
    const summary = summaryFromStats(stats);

    expect(summary.avgMs).toBe(30);
    expect(summary.maxMs).toBe(60);
    expect(summary.errorRate).toBeCloseTo(1 / 3);
  });

  // Tracked exactly rather than read off the histogram: the first bucket is 2 ms wide, so a bucketed
  // answer could not tell a 0.4 ms best case from a 1.9 ms one — the difference between a local hop and a
  // network one.
  it('tracks the fastest request exactly, not to its bucket', () => {
    const stats = record([duration(0.4), duration(20), duration(60)]);

    expect(summaryFromStats(stats).minMs).toBe(0.4);
  });

  // An average is moved by a single outlier; the median is what says a typical request was fine.
  it('reports a median that one slow outlier cannot move', () => {
    const stats = record([...Array.from({ length: 999 }, () => duration(20)), duration(30000)]);
    const summary = summaryFromStats(stats);

    expect(summary.p50Ms).toBeLessThanOrEqual(22);
    expect(summary.avgMs).toBeGreaterThan(45);
  });

  it('keeps the peak concurrency reading', () => {
    const stats = record([{ metric: 'vus', value: 12 }, { metric: 'vus', value: 200 }, { metric: 'vus', value: 3 }]);

    expect(summaryFromStats(stats).peakConcurrentRequests).toBe(200);
  });

  it('ignores metrics it does not aggregate and non-numeric values', () => {
    const stats = record([{ metric: 'data_sent', value: 99 }, duration(Number.NaN), duration(undefined)]);

    expect(summaryFromStats(stats).requestCount).toBe(0);
  });
});

describe('percentiles from the histogram', () => {
  it('resolves a percentile to within its bucket width in the sub-second range', () => {
    // 100 requests: 1..100 ms. True p95 is 95 ms; buckets are 2 ms wide here.
    const stats = record(Array.from({ length: 100 }, (_, index) => duration(index + 1)));
    const summary = summaryFromStats(stats);

    expect(summary.p95Ms).toBeGreaterThanOrEqual(95);
    expect(summary.p95Ms).toBeLessThanOrEqual(97);
  });

  it('never reports a percentile above the largest duration actually seen', () => {
    const stats = record([duration(3), duration(5), duration(7)]);
    const summary = summaryFromStats(stats);

    expect(summary.p99Ms).toBe(7);
    expect(summary.maxMs).toBe(7);
  });

  it('separates a slow tail from the body of the distribution', () => {
    const stats = record([
      ...Array.from({ length: 95 }, () => duration(200)),
      ...Array.from({ length: 5 }, () => duration(12000))
    ]);
    const summary = summaryFromStats(stats);

    expect(summary.p95Ms).toBeLessThanOrEqual(300);
    expect(summary.p99Ms).toBeGreaterThanOrEqual(10000);
  });

  it('falls back to the exact maximum for a duration past the last bucket bound', () => {
    const stats = record([duration(90000)]);

    expect(summaryFromStats(stats).p95Ms).toBe(90000);
  });
});

describe('mergeDurationStats', () => {
  it('adds up flows into one run-wide accumulator', () => {
    const a = record([duration(10), failed(1)]);
    const b = record([duration(30), duration(50), failed(0), failed(0)]);

    const summary = summaryFromStats(mergeDurationStats([a, b, null]));

    expect(summary.requestCount).toBe(3);
    expect(summary.avgMs).toBe(30);
    expect(summary.maxMs).toBe(50);
    expect(summary.errorRate).toBeCloseTo(1 / 3);
  });

  it('takes the fastest request across every flow', () => {
    const a = record([duration(50), duration(80)]);
    const b = record([duration(9), duration(400)]);

    expect(summaryFromStats(mergeDurationStats([a, b])).minMs).toBe(9);
  });

  // A flow that sent nothing has no minimum, and folding its absence in as 0 would report the run's
  // fastest request as instant.
  it('ignores a flow that recorded no requests when taking the fastest', () => {
    const a = record([duration(50)]);

    expect(summaryFromStats(mergeDurationStats([a, createDurationStats()])).minMs).toBe(50);
  });

  it('takes the highest peak concurrency rather than summing per-flow readings', () => {
    // k6's `vus` gauge is already test-wide; adding flows together would multiply it.
    const a = record([{ metric: 'vus', value: 120 }]);
    const b = record([{ metric: 'vus', value: 80 }]);

    expect(summaryFromStats(mergeDurationStats([a, b])).peakConcurrentRequests).toBe(120);
  });

  it('sums dropped iterations across flows', () => {
    const a = record([dropped(3)]);
    const b = record([dropped(4), dropped(1)]);

    expect(summaryFromStats(mergeDurationStats([a, b])).droppedIterations).toBe(8);
  });

  it('spans the union of the flows\' traffic windows rather than adding their rates', () => {
    // Two flows each sending 2 requests over the same 2 seconds is 2 req/s for the run, not 4.
    const a = record([at('2026-01-01T00:00:00Z', 10), at('2026-01-01T00:00:02Z', 10)]);
    const b = record([at('2026-01-01T00:00:00Z', 10), at('2026-01-01T00:00:02Z', 10)]);

    expect(summaryFromStats(mergeDurationStats([a, b])).requestsPerSecond).toBe(2);
  });
});

describe('throughput', () => {
  it('derives requests per second from the window the traffic spanned', () => {
    const stats = record([
      at('2026-01-01T00:00:00Z', 5),
      at('2026-01-01T00:00:02Z', 5),
      at('2026-01-01T00:00:04Z', 5),
      at('2026-01-01T00:00:08Z', 5)
    ]);

    expect(summaryFromStats(stats).requestsPerSecond).toBe(0.5);
  });

  it('reports no rate for a single request rather than dividing by a zero span', () => {
    const stats = record([at('2026-01-01T00:00:00Z', 5)]);

    expect(summaryFromStats(stats).requestsPerSecond).toBeNull();
  });

  it('reports no rate when k6 gave the points no timestamps', () => {
    expect(summaryFromStats(record([duration(5), duration(9)])).requestsPerSecond).toBeNull();
  });
});

describe('dropped iterations', () => {
  it('accumulates the count k6 reports per point', () => {
    const stats = record([duration(10), dropped(2), dropped(5)]);

    expect(summaryFromStats(stats).droppedIterations).toBe(7);
  });

  it('reports the count even on a run that sent nothing', () => {
    expect(summaryFromStats(record([dropped(9)])).droppedIterations).toBe(9);
  });
});

describe('bucketDistribution', () => {
  it('returns nothing for a run with no requests', () => {
    expect(bucketDistribution(createDurationStats())).toEqual([]);
  });

  it('trims to the range that actually holds requests', () => {
    const bins = bucketDistribution(record([duration(50), duration(52), duration(54)]));

    // Without trimming this would be 321 bins spanning 0–60s for three readings around 50 ms.
    expect(bins.length).toBeLessThanOrEqual(3);
    expect(bins[0].fromMs).toBeGreaterThanOrEqual(48);
    expect(bins[bins.length - 1].toMs).toBeLessThanOrEqual(56);
  });

  it('preserves the total request count across the bins', () => {
    const stats = record([
      ...Array.from({ length: 300 }, () => duration(40)),
      ...Array.from({ length: 20 }, () => duration(4000))
    ]);
    const bins = bucketDistribution(stats);

    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(320);
  });

  it('never exceeds the requested bin count', () => {
    const stats = record(Array.from({ length: 500 }, (_, index) => duration(index * 20)));

    expect(bucketDistribution(stats, { maxBins: 12 }).length).toBeLessThanOrEqual(12);
  });

  it('keeps two separated peaks distinguishable', () => {
    // The shape a warm and a cold path produce — invisible in any single percentile.
    const stats = record([
      ...Array.from({ length: 100 }, () => duration(30)),
      ...Array.from({ length: 100 }, () => duration(3000))
    ]);
    const populated = bucketDistribution(stats).filter((bin) => bin.count > 0);

    expect(populated.length).toBe(2);
    expect(populated[0].count).toBe(100);
    expect(populated[1].count).toBe(100);
  });

  it('leaves the overflow bin without an upper bound', () => {
    const bins = bucketDistribution(record([duration(90000)]));

    expect(bins[bins.length - 1].toMs).toBeNull();
  });
});
