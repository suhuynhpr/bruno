const { createFailureTimeline, recordFailureTimelinePoint, failureTimelineSeries } = require('./failureTimeline');

const failedPoint = (time, tags = { status: '502' }) => ({ metric: 'http_req_failed', value: 1, time, tags });

describe('recordFailureTimelinePoint', () => {
  it('buckets failures by second under a per-status label', () => {
    const timeline = createFailureTimeline();
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:00.100Z'));
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:00.900Z'));
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:01.000Z', { status: '504' }));

    const seconds = Object.values(timeline.bySecond);
    expect(seconds).toEqual([{ 'HTTP 502': 2 }, { 'HTTP 504': 1 }]);
  });

  it('labels a request that never got a response as a network error', () => {
    const timeline = createFailureTimeline();
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:00Z', { error: 'dial timeout' }));

    expect(Object.values(timeline.bySecond)).toEqual([{ 'network error': 1 }]);
  });

  it('ignores successes and other metrics', () => {
    const timeline = createFailureTimeline();
    recordFailureTimelinePoint(timeline, { metric: 'http_req_failed', value: 0, time: '2026-08-18T10:00:00Z' });
    recordFailureTimelinePoint(timeline, { metric: 'http_req_duration', value: 1, time: '2026-08-18T10:00:00Z' });

    expect(timeline.bySecond).toEqual({});
  });
});

describe('failureTimelineSeries', () => {
  it('returns a dense series with quiet seconds preserved as gaps', () => {
    const timeline = createFailureTimeline();
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:00Z'));
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:03Z'));

    const { rows, labels } = failureTimelineSeries(timeline);

    expect(labels).toEqual(['HTTP 502']);
    expect(rows.map((row) => row.counts['HTTP 502'] || 0)).toEqual([1, 0, 0, 1]);
  });

  it('anchors second zero to the run start when given one', () => {
    const timeline = createFailureTimeline();
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:05Z'));

    const { rows } = failureTimelineSeries(timeline, { startMs: Date.parse('2026-08-18T10:00:00Z') });

    expect(rows).toHaveLength(6);
    expect(rows[5].counts).toEqual({ 'HTTP 502': 1 });
  });

  it('orders labels by total count so the dominant failure leads the legend', () => {
    const timeline = createFailureTimeline();
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:00Z', { status: '504' }));
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:01Z'));
    recordFailureTimelinePoint(timeline, failedPoint('2026-08-18T10:00:02Z'));

    expect(failureTimelineSeries(timeline).labels).toEqual(['HTTP 502', 'HTTP 504']);
  });

  it('returns empty series for a run without failures', () => {
    expect(failureTimelineSeries(createFailureTimeline())).toEqual({ rows: [], labels: [] });
  });
});
