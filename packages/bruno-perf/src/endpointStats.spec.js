const {
  createEndpointStats,
  recordEndpointPoint,
  mergeEndpointStats,
  endpointSummaries
} = require('./endpointStats');

const point = (metric, value, name) => ({ metric, value, tags: name === undefined ? {} : { name } });

const record = (points) => {
  const byEndpoint = createEndpointStats();
  points.forEach((p) => recordEndpointPoint(byEndpoint, p));
  return byEndpoint;
};

describe('recordEndpointPoint', () => {
  it('keeps each endpoint\'s readings apart', () => {
    const byEndpoint = record([
      point('http_req_duration', 100, 'Fast'),
      point('http_req_duration', 900, 'Slow')
    ]);
    const summaries = endpointSummaries(byEndpoint);

    expect(summaries.map((row) => row.endpoint)).toEqual(['Slow', 'Fast']);
    expect(summaries[0].summary.requestCount).toBe(1);
  });

  it('skips run-level metrics, which belong to no endpoint', () => {
    // k6 leaves `vus` and `dropped_iterations` untagged by name; bucketing them would invent an
    // endpoint out of a run-wide gauge.
    const byEndpoint = record([point('vus', 20), point('dropped_iterations', 3)]);

    expect(Object.keys(byEndpoint)).toEqual([]);
  });

  it('sorts slowest first, so a failing run\'s culprit reads at the top', () => {
    const byEndpoint = record([
      point('http_req_duration', 10, 'A'),
      point('http_req_duration', 5000, 'B'),
      point('http_req_duration', 400, 'C')
    ]);

    expect(endpointSummaries(byEndpoint).map((row) => row.endpoint)).toEqual(['B', 'C', 'A']);
  });
});

describe('endpointSummaries verdicts', () => {
  const byEndpoint = () =>
    record([
      point('http_req_duration', 400, 'Slow'),
      point('http_req_duration', 50, 'Fast'),
      point('http_req_failed', 1, 'Slow'),
      point('http_req_failed', 0, 'Fast')
    ]);

  it('marks an endpoint over its own p95 limit', () => {
    const rows = endpointSummaries(byEndpoint(), { Slow: { p95Ms: 200 } });
    const slow = rows.find((row) => row.endpoint === 'Slow');

    expect(slow.p95Breached).toBe(true);
    expect(slow.breached).toBe(true);
  });

  it('leaves an endpoint inside its limit unmarked', () => {
    const rows = endpointSummaries(byEndpoint(), { Fast: { p95Ms: 200 } });
    const fast = rows.find((row) => row.endpoint === 'Fast');

    expect(fast.breached).toBe(false);
  });

  it('marks an endpoint over its own error-rate limit', () => {
    const rows = endpointSummaries(byEndpoint(), { Slow: { maxErrorRate: 0.5 } });
    const slow = rows.find((row) => row.endpoint === 'Slow');

    expect(slow.errorBreached).toBe(true);
  });

  it('lists an endpoint with no declared limit, and never calls it breached', () => {
    // It is still part of how the run behaved — and an unbounded endpoint at the top of the table is
    // often the finding.
    const rows = endpointSummaries(byEndpoint(), {});

    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.breached === false)).toBe(true);
  });

  it('judges each endpoint against its own limit rather than a shared one', () => {
    // The point of per-endpoint limits: 400 ms passes for the endpoint allowed 2 s and fails for the
    // one held to 200 ms, and no single global figure can express that.
    const rows = endpointSummaries(byEndpoint(), { Slow: { p95Ms: 2000 }, Fast: { p95Ms: 10 } });

    expect(rows.find((row) => row.endpoint === 'Slow').breached).toBe(false);
    expect(rows.find((row) => row.endpoint === 'Fast').breached).toBe(true);
  });
});

describe('mergeEndpointStats', () => {
  it('combines the same endpoint reached from two flows', () => {
    const a = record([point('http_req_duration', 100, 'Shared')]);
    const b = record([point('http_req_duration', 300, 'Shared')]);

    const rows = endpointSummaries(mergeEndpointStats([a, b]));

    expect(rows).toHaveLength(1);
    expect(rows[0].summary.requestCount).toBe(2);
    expect(rows[0].summary.avgMs).toBe(200);
  });

  it('tolerates a flow that recorded nothing', () => {
    const rows = endpointSummaries(mergeEndpointStats([record([point('http_req_duration', 7, 'A')]), null, {}]));

    expect(rows[0].endpoint).toBe('A');
  });
});
