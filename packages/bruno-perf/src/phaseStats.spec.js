const {
  createPhaseStats,
  recordPhasePoint,
  mergePhaseStats,
  phaseMeans,
  phaseBreakdown
} = require('./phaseStats');

const point = (metric, value) => ({ metric, value });

const record = (points) => {
  const stats = createPhaseStats();
  points.forEach((p) => recordPhasePoint(stats, p));
  return stats;
};

// One request as k6 actually reported it: an https call that had to open the connection first.
// Taken from a real k6 v2.2.0 run, which is where the additive relationships below come from.
const COLD_REQUEST = [
  point('http_req_blocked', 786.84),
  point('http_req_connecting', 240.17),
  point('http_req_tls_handshaking', 526.8),
  point('http_req_sending', 1.76),
  point('http_req_waiting', 240.09),
  point('http_req_receiving', 1.24)
];

describe('recordPhasePoint', () => {
  it('accumulates each phase separately', () => {
    const means = phaseMeans(record([point('http_req_waiting', 10), point('http_req_waiting', 30)]));

    expect(means.waitingMs).toBe(20);
  });

  it('averages a phase over the requests that reported it, not over every request', () => {
    // `waiting` came twice, `blocked` once — dividing both by 2 would halve the blocked figure.
    const means = phaseMeans(record([
      point('http_req_waiting', 10),
      point('http_req_waiting', 30),
      point('http_req_blocked', 100)
    ]));

    expect(means.waitingMs).toBe(20);
    expect(means.blockedMs).toBe(100);
  });

  it('ignores metrics that are not phases, and non-numeric values', () => {
    const means = phaseMeans(record([
      point('http_req_duration', 500),
      point('vus', 12),
      point('http_req_waiting', Number.NaN)
    ]));

    expect(means.waitingMs).toBe(0);
  });
});

describe('phaseBreakdown', () => {
  it('returns null when there is no time to apportion', () => {
    expect(phaseBreakdown(phaseMeans(createPhaseStats()))).toBeNull();
    expect(phaseBreakdown(null)).toBeNull();
  });

  it('apportions the total across the four slices, and they sum back to it', () => {
    const breakdown = phaseBreakdown(phaseMeans(record(COLD_REQUEST)));
    const summed = breakdown.segments.reduce((total, segment) => total + segment.meanMs, 0);

    expect(summed).toBeCloseTo(breakdown.totalMeanMs, 6);
    expect(breakdown.segments.reduce((total, segment) => total + segment.share, 0)).toBeCloseTo(1, 6);
  });

  it('excludes connecting and TLS from the slices, since they are inside blocked', () => {
    // Counting them as their own slices would attribute their time twice: 786 of blocked already
    // contains the 240 of TCP and the 527 of TLS.
    const breakdown = phaseBreakdown(phaseMeans(record(COLD_REQUEST)));

    expect(breakdown.segments.map((segment) => segment.field)).toEqual([
      'blockedMs', 'sendingMs', 'waitingMs', 'receivingMs'
    ]);
    expect(breakdown.totalMeanMs).toBeCloseTo(786.84 + 1.76 + 240.09 + 1.24, 6);
  });

  it('reports the request time a threshold covers separately from the total', () => {
    // k6 measures http_req_duration = sending + waiting + receiving; blocked is not part of it, so
    // this gap is precisely what a p95 threshold cannot see.
    const breakdown = phaseBreakdown(phaseMeans(record(COLD_REQUEST)));

    expect(breakdown.requestMeanMs).toBeCloseTo(1.76 + 240.09 + 1.24, 6);
    expect(breakdown.totalMeanMs - breakdown.requestMeanMs).toBeCloseTo(786.84, 6);
  });

  it('surfaces connecting and TLS as the explanation of the connection slice', () => {
    const breakdown = phaseBreakdown(phaseMeans(record(COLD_REQUEST)));

    expect(breakdown.connectingMeanMs).toBeCloseTo(240.17, 6);
    expect(breakdown.tlsMeanMs).toBeCloseTo(526.8, 6);
  });

  it('attributes a warm keep-alive run almost entirely to the server', () => {
    // The same endpoint on a reused connection: blocked drops to zero and the shape inverts.
    const breakdown = phaseBreakdown(phaseMeans(record([
      point('http_req_blocked', 0),
      point('http_req_sending', 0.42),
      point('http_req_waiting', 238.59),
      point('http_req_receiving', 0.17)
    ])));
    const server = breakdown.segments.find((segment) => segment.field === 'waitingMs');

    expect(server.share).toBeGreaterThan(0.99);
  });
});

describe('mergePhaseStats', () => {
  it('combines flows into one run-wide mean weighted by request count', () => {
    // One flow saw 1 request at 300ms of server time, the other 3 at 100ms: the run's mean is 150,
    // not the 200 that averaging the two flow means would give.
    const slow = record([point('http_req_waiting', 300)]);
    const fast = record([
      point('http_req_waiting', 100),
      point('http_req_waiting', 100),
      point('http_req_waiting', 100)
    ]);

    expect(phaseMeans(mergePhaseStats([slow, fast])).waitingMs).toBe(150);
  });

  it('tolerates a flow that never reported anything', () => {
    const means = phaseMeans(mergePhaseStats([record([point('http_req_waiting', 40)]), null, undefined, {}]));

    expect(means.waitingMs).toBe(40);
  });
});
