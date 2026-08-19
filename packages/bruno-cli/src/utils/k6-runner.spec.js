const { parseMetricLines, THRESHOLD_FAILURE_EXIT_CODE } = require('./k6-runner');

describe('parseMetricLines', () => {
  const collect = (buffer) => {
    const points = [];
    const remainder = parseMetricLines(buffer, (point) => points.push(point));
    return { points, remainder };
  };

  it('extracts the metrics the summary is computed from', () => {
    const buffer = [
      JSON.stringify({ type: 'Point', metric: 'http_req_duration', data: { value: 12.5, time: 't1' } }),
      JSON.stringify({ type: 'Point', metric: 'http_req_failed', data: { value: 0 } }),
      ''
    ].join('\n');

    expect(collect(buffer).points).toEqual([
      { metric: 'http_req_duration', value: 12.5, time: 't1', tags: undefined },
      { metric: 'http_req_failed', value: 0, time: undefined, tags: undefined }
    ]);
  });

  it('ignores metrics outside the set the summary uses', () => {
    const buffer = `${JSON.stringify({ type: 'Point', metric: 'data_sent', data: { value: 99 } })}\n`;

    expect(collect(buffer).points).toEqual([]);
  });

  it('ignores non-Point entries such as metric declarations', () => {
    const buffer = `${JSON.stringify({ type: 'Metric', metric: 'http_req_duration', data: {} })}\n`;

    expect(collect(buffer).points).toEqual([]);
  });

  it('returns a partial trailing line so a split chunk is not lost', () => {
    const complete = JSON.stringify({ type: 'Point', metric: 'http_reqs', data: { value: 1 } });
    const { points, remainder } = collect(`${complete}\n{"type":"Point","met`);

    expect(points).toHaveLength(1);
    expect(remainder).toBe('{"type":"Point","met');
  });

  it('skips a malformed line rather than aborting the whole stream', () => {
    const good = JSON.stringify({ type: 'Point', metric: 'vus', data: { value: 5 } });
    const { points } = collect(`not-json\n${good}\n`);

    expect(points).toEqual([{ metric: 'vus', value: 5, time: undefined, tags: undefined }]);
  });
});

describe('THRESHOLD_FAILURE_EXIT_CODE', () => {
  it('matches k6\'s documented threshold-breach exit code', () => {
    expect(THRESHOLD_FAILURE_EXIT_CODE).toBe(99);
  });
});
