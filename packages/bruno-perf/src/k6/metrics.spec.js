const { METRICS_OF_INTEREST, CHARTED_METRICS, isSetupPhaseMetric } = require('./metrics');

describe('METRICS_OF_INTEREST', () => {
  // One list, imported by the electron and CLI stream parsers alike. Split in two, a metric added to
  // one host is silently absent from the other's summary, which reads as the target not producing it.
  it('admits every metric the summary and its breakdowns are built from', () => {
    for (const metric of [
      'http_req_duration',
      'http_req_failed',
      'http_reqs',
      'vus',
      'dropped_iterations',
      'checks',
      'http_req_blocked',
      'http_req_connecting',
      'http_req_tls_handshaking',
      'http_req_sending',
      'http_req_waiting',
      'http_req_receiving'
    ]) {
      expect(METRICS_OF_INTEREST.has(metric)).toBe(true);
    }
  });

  it('leaves out metrics nothing reads', () => {
    expect(METRICS_OF_INTEREST.has('iterations')).toBe(false);
    expect(METRICS_OF_INTEREST.has('data_sent')).toBe(false);
  });
});

describe('CHARTED_METRICS', () => {
  // The renderer's point buffer is fixed-size. The six phase metrics are per request, so admitting
  // them would leave one slot in six for the durations the charts are actually drawn from.
  it('excludes the phase metrics, which are only ever read as run-long totals', () => {
    for (const metric of ['http_req_blocked', 'http_req_waiting', 'http_req_sending', 'http_req_receiving']) {
      expect(METRICS_OF_INTEREST.has(metric)).toBe(true);
      expect(CHARTED_METRICS.has(metric)).toBe(false);
    }
  });

  // One point per assertion per request, and nothing plots them — admitted, they would crowd out the
  // durations the sparklines are drawn from exactly as the phase metrics would.
  it('excludes the checks metric, which is read as run-long counts', () => {
    expect(METRICS_OF_INTEREST.has('checks')).toBe(true);
    expect(CHARTED_METRICS.has('checks')).toBe(false);
  });

  it('keeps the series the charts draw', () => {
    expect(CHARTED_METRICS.has('http_req_duration')).toBe(true);
    expect(CHARTED_METRICS.has('http_reqs')).toBe(true);
    expect(CHARTED_METRICS.has('vus')).toBe(true);
  });
});

describe('isSetupPhaseMetric', () => {
  // Verified against k6 v2.2.0: a request issued from setup() is tagged group="::setup" and carries
  // no scenario tag, which is what makes it both identifiable and unroutable.
  it('identifies a request issued by the setup phase', () => {
    expect(isSetupPhaseMetric({ group: '::setup', name: 'Login' })).toBe(true);
  });

  it('leaves a measured request alone', () => {
    expect(isSetupPhaseMetric({ group: '', scenario: 'flow_0_a', name: 'Get users' })).toBe(false);
  });

  it('leaves an untagged run-level gauge alone', () => {
    expect(isSetupPhaseMetric({})).toBe(false);
    expect(isSetupPhaseMetric(undefined)).toBe(false);
  });
});
