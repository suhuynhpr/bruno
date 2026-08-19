const { perfJUnitReport } = require('./perf-junit');

const baseReport = {
  source: 'checkout.perf-flow.json',
  summary: { p95Ms: 200, errorRate: 0.001, requestCount: 1000 },
  thresholds: { p95Ms: 500, maxErrorRate: 0.01 },
  durationMs: 30000
};

const suiteOf = (overrides) => perfJUnitReport({ ...baseReport, ...overrides }).testsuites.testsuite[0];
const casesOf = (overrides) => suiteOf(overrides).testcase;
const named = (cases, name) => cases.find((entry) => entry['@name'] === name);
const failed = (cases) => cases.filter((entry) => entry.failure);

describe('perfJUnitReport', () => {
  it('reports the run-wide limits as passing cases when both were met', () => {
    const cases = casesOf();

    expect(named(cases, 'p95 under 500 ms').failure).toBeUndefined();
    expect(named(cases, 'error rate under 1.00%').failure).toBeUndefined();
  });

  // The message carries the numbers: a CI page shows the failure text, and "p95 too high" would send the
  // reader back to the log the report was meant to replace.
  it('fails a breached limit with the reading that breached it', () => {
    const cases = casesOf({ summary: { ...baseReport.summary, p95Ms: 812 } });

    expect(named(cases, 'p95 under 500 ms').failure[0]['@message'])
      .toBe('p95 was 812 ms, over the 500 ms limit');
  });

  it('fails a breached error-rate limit with the rate', () => {
    const cases = casesOf({ summary: { ...baseReport.summary, errorRate: 0.14 } });

    expect(named(cases, 'error rate under 1.00%').failure[0]['@message'])
      .toBe('error rate was 14.00%, over the 1.00% limit');
  });

  describe('endpoints', () => {
    const endpoint = (overrides) => ({
      endpoint: 'Checkout',
      summary: { p95Ms: 900, errorRate: 0.02, requestCount: 400 },
      limits: {},
      p95Breached: false,
      errorBreached: false,
      ...overrides
    });

    it('reports one case per limit an endpoint declared', () => {
      const cases = casesOf({ endpoints: [endpoint({ limits: { p95Ms: 800, maxErrorRate: 0.01 } })] });

      expect(named(cases, 'Checkout — p95 under 800 ms')).toBeDefined();
      expect(named(cases, 'Checkout — error rate under 1.00%')).toBeDefined();
    });

    // Measured, not judged: a passing case would tell a dashboard something was checked when nothing was.
    it('reports nothing for an endpoint that declared no limit', () => {
      const cases = casesOf({ endpoints: [endpoint()] });

      expect(cases.filter((entry) => entry['@classname'] === 'Endpoints')).toEqual([]);
    });

    it('fails the endpoint that breached, naming its own limit', () => {
      const cases = casesOf({
        endpoints: [endpoint({ limits: { p95Ms: 800 }, p95Breached: true })]
      });

      expect(named(cases, 'Checkout — p95 under 800 ms').failure[0]['@message'])
        .toBe('p95 was 900 ms over 400 requests, past its 800 ms limit');
    });
  });

  describe('assertions', () => {
    const check = (overrides) => ({
      endpoint: 'Echo',
      check: 'status is 200',
      passed: 300,
      failed: 0,
      total: 300,
      passRate: 1,
      ...overrides
    });

    // A check that ran and passed is a real result; a pipeline is entitled to the full inventory of what
    // was verified, not only what broke.
    it('reports a passing assertion as a passing case', () => {
      const cases = casesOf({ checks: [check()] });

      expect(named(cases, 'Echo — status is 200').failure).toBeUndefined();
    });

    // Under load an assertion is evaluated thousands of times, so the count is the finding — a boolean
    // would report 6 failures in 1000 the same way it reports 1000 in 1000.
    it('fails a partly failing assertion with how often it failed', () => {
      const cases = casesOf({ checks: [check({ passed: 994, failed: 6, passRate: 0.994, total: 1000 })] });

      expect(named(cases, 'Echo — status is 200').failure[0]['@message'])
        .toBe('6 of 1000 evaluations failed (99.40% passed)');
    });
  });

  describe('baseline', () => {
    it('reports nothing when no baseline was given', () => {
      expect(casesOf().filter((entry) => entry['@classname'] === 'Baseline')).toEqual([]);
    });

    it('reports a run inside the tolerance as a pass', () => {
      const cases = casesOf({ baselineComparison: { p95Delta: 0.03, regressed: false }, tolerance: 0.1 });

      expect(named(cases, 'p95 within 10% of the baseline').failure).toBeUndefined();
    });

    it('fails a regression with the movement that caused it', () => {
      const cases = casesOf({ baselineComparison: { p95Delta: 0.451, regressed: true }, tolerance: 0.05 });

      expect(named(cases, 'p95 within 5% of the baseline').failure[0]['@message'])
        .toBe('p95 moved +45.1% against the baseline, past the 5% allowed');
    });
  });

  describe('context', () => {
    // The same test against staging and production produces two unrelated numbers, and a CI page that
    // cannot tell them apart invites the comparison the history table already refuses to make.
    it('carries what the run was pointed at as suite properties', () => {
      const suite = suiteOf({
        context: {
          environmentName: 'staging',
          targets: ['api.staging.example.com'],
          git: { commit: 'a1b2c3d', branch: 'main', dirty: false }
        }
      });

      expect(suite.properties.property).toEqual([
        { '@name': 'environment', '@value': 'staging' },
        { '@name': 'targets', '@value': 'api.staging.example.com' },
        { '@name': 'commit', '@value': 'a1b2c3d' },
        { '@name': 'branch', '@value': 'main' },
        { '@name': 'workingTreeClean', '@value': 'true' }
      ]);
    });

    // A commit recorded against a modified tree does not describe what ran.
    it('records a modified working tree', () => {
      const suite = suiteOf({
        context: { environmentName: null, targets: [], git: { commit: 'a1b2c3d', branch: null, dirty: true } }
      });
      const properties = Object.fromEntries(suite.properties.property.map((p) => [p['@name'], p['@value']]));

      expect(properties.workingTreeClean).toBe('false');
      expect(properties.environment).toBe('none');
      // Reported as unknown rather than guessed, when every URL began with a runtime value.
      expect(properties.targets).toBe('unknown');
      expect(properties.branch).toBeUndefined();
    });

    it('omits properties for a run with no recorded context', () => {
      expect(suiteOf().properties).toBeUndefined();
    });
  });

  describe('counts', () => {
    it('declares the same totals a parser will find in the document', () => {
      const suite = suiteOf({
        summary: { ...baseReport.summary, p95Ms: 812, errorRate: 0.14 },
        checks: [{ endpoint: 'Echo', check: 'status is 200', passed: 0, failed: 3, total: 3, passRate: 0 }]
      });

      expect(suite['@tests']).toBe(suite.testcase.length);
      expect(suite['@failures']).toBe(failed(suite.testcase).length);
      expect(suite['@failures']).toBe(3);
      expect(suite['@errors']).toBe(0);
    });

    it('reports the run\'s elapsed time in seconds', () => {
      expect(suiteOf({ durationMs: 42500 })['@time']).toBe('42.500');
    });
  });

  // k6 exits 0 when every iteration threw before its first request. Handed no file at all a pipeline sees
  // "no tests ran", which many CI systems treat as a soft pass — so the failure has to be in the document.
  describe('a run that produced no readings', () => {
    const errored = () => suiteOf({ error: 'The run finished without sending a request.' });

    it('reports it as a suite error rather than an empty document', () => {
      const suite = errored();

      expect(suite['@errors']).toBe(1);
      expect(suite['@tests']).toBe(1);
      expect(suite.testcase[0].error[0]['@message']).toBe('The run finished without sending a request.');
    });

    it('does not report limits as met when nothing was measured', () => {
      expect(errored().testcase.map((entry) => entry['@name'])).toEqual(['The run produced readings']);
    });
  });
});
