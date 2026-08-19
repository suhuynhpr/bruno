const { deriveFindings, buildAnalysisReportHtml } = require('./analysisReport');

const run = ({
  vus,
  p95Ms,
  errorRate = 0,
  startedAt,
  verdict = 'passed',
  phaseMeans = null,
  failures = null,
  failureTimeline = null,
  endpoints = null
}) => ({
  runUid: `run-${vus}-${startedAt}`,
  startedAt,
  verdict,
  config: { loadModel: 'vus', vus, durationSeconds: 60, thresholds: { p95Ms: 500, maxErrorRate: 0.01 } },
  context: { environmentName: 'stg', targets: ['gw.example.com'] },
  summary: { requestCount: 1000, p50Ms: p95Ms / 4, p95Ms, p99Ms: p95Ms * 2, maxMs: p95Ms * 3, errorRate, requestsPerSecond: 50, phaseMeans },
  failures,
  failureTimeline,
  endpoints
});

const THRESHOLDS = { p95Ms: 500, maxErrorRate: 0.01 };

describe('deriveFindings', () => {
  it('names the level where limits first break and the capacity below it', () => {
    const findings = deriveFindings({
      runs: [run({ vus: 100, p95Ms: 3400, startedAt: 3 }), run({ vus: 50, p95Ms: 1300, startedAt: 2 }), run({ vus: 10, p95Ms: 330, startedAt: 1 })],
      thresholds: THRESHOLDS
    });

    const capacity = findings.find((entry) => entry.finding.includes('first exceeded'));
    expect(capacity.finding).toContain('50 VUs');
    expect(capacity.recommendation).toContain('about 10 VUs');
  });

  it('points at server-side processing when the waiting phase dominates', () => {
    const findings = deriveFindings({
      runs: [run({ vus: 100, p95Ms: 3400, startedAt: 1, phaseMeans: { blockedMs: 1, connectingMs: 0, tlsMs: 0, sendingMs: 0, waitingMs: 960, receivingMs: 13 } })],
      thresholds: THRESHOLDS
    });

    const phase = findings.find((entry) => entry.finding.includes('Server processing'));
    expect(phase.finding).toContain('99%');
    expect(phase.recommendation).toContain('database');
  });

  it('recommends pool tuning when the dominant failure is a gateway error', () => {
    const failures = [{ status: 502, error: null, reason: 'HTTP 502 Bad Gateway', count: 120, endpoints: [{ endpoint: 'calendar / list', count: 90 }] }];
    const findings = deriveFindings({ runs: [run({ vus: 100, p95Ms: 300, startedAt: 1, failures })], thresholds: THRESHOLDS });

    const failure = findings.find((entry) => entry.finding.includes('HTTP 502'));
    expect(failure.finding).toContain('calendar / list');
    expect(failure.recommendation).toContain('worker and connection pools');
  });

  it('flags bursty failures as a capacity cliff', () => {
    const failureTimeline = { bySecond: { 100: { 'HTTP 502': 40 }, 101: { 'HTTP 502': 60 }, 110: {} } };
    // Dense series spans 100..110 (11 seconds); only 2 carry failures.
    const failures = [{ status: 502, reason: 'HTTP 502 Bad Gateway', count: 100, endpoints: [] }];
    delete failureTimeline.bySecond[110];
    failureTimeline.bySecond[110] = { 'HTTP 502': 0 };

    const findings = deriveFindings({
      runs: [run({ vus: 100, p95Ms: 300, startedAt: 1, failures, failureTimeline })],
      thresholds: THRESHOLDS
    });

    expect(findings.some((entry) => entry.finding.includes('bursty'))).toBe(true);
  });

  it('reports a regression against the pinned baseline', () => {
    const current = run({ vus: 100, p95Ms: 900, startedAt: 2 });
    const baseline = run({ vus: 100, p95Ms: 600, startedAt: 1 });

    const findings = deriveFindings({ runs: [current], thresholds: THRESHOLDS, baseline });

    const trend = findings.find((entry) => entry.finding.includes('baseline'));
    expect(trend.finding).toContain('50% slower');
  });

  it('produces nothing when there is nothing to say', () => {
    expect(deriveFindings({ runs: [], thresholds: THRESHOLDS })).toEqual([]);
  });
});

describe('buildAnalysisReportHtml', () => {
  const runs = [
    run({ vus: 100, p95Ms: 3400, errorRate: 0.02, startedAt: 3, verdict: 'failed', endpoints: [{ endpoint: 'calendar / list', summary: { requestCount: 500, p50Ms: 100, p95Ms: 3000, errorRate: 0.04 }, limits: { p95Ms: 500 }, breached: true }] }),
    run({ vus: 10, p95Ms: 330, startedAt: 1 })
  ];

  it('carries the identity, findings, capacity table, and history in one document', () => {
    const html = buildAnalysisReportHtml({ itemName: 'checkout-load', generatedAt: 1787066324489, runs, thresholds: THRESHOLDS });

    expect(html).toContain('checkout-load — performance report');
    expect(html).toContain('Findings and next steps');
    expect(html).toContain('first exceeded');
    expect(html).toContain('Capacity by load level');
    expect(html).toContain('calendar / list');
    expect(html).toContain('Run history');
    expect(html).toContain('gw.example.com');
  });

  it('escapes untrusted names so a hostile request name cannot script the report', () => {
    const hostile = run({ vus: 10, p95Ms: 100, startedAt: 1 });
    hostile.context.environmentName = '<script>alert(1)</script>';

    const html = buildAnalysisReportHtml({ itemName: '<img onerror=x>', generatedAt: 0, runs: [hostile], thresholds: THRESHOLDS });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img onerror=x>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('says why an old record carries no endpoint table instead of silently omitting it', () => {
    const bare = run({ vus: 10, p95Ms: 100, startedAt: 1 });
    delete bare.endpoints;
    delete bare.failures;
    delete bare.failureTimeline;

    const html = buildAnalysisReportHtml({ itemName: 'legacy', generatedAt: 0, runs: [bare], thresholds: THRESHOLDS });

    expect(html).toContain('Run history');
    expect(html).toContain('recorded before per-endpoint detail was kept');
  });
});
