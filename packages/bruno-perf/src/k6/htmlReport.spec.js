const { htmlReportOutputArg } = require('./htmlReport');

describe('htmlReportOutputArg', () => {
  it('exports to the given path', () => {
    expect(htmlReportOutputArg('/tmp/run.html')).toContain('export=%2Ftmp%2Frun.html');
  });

  // k6 parses these as a URL query, so an unencoded `&` would end the export value and the report
  // would be written somewhere else. Verified against k6 v2.2.0: k6 decodes what is encoded here.
  it('percent-encodes a path that would otherwise break the query', () => {
    expect(htmlReportOutputArg('/tmp/odd dir & more/run.html'))
      .toContain('export=%2Ftmp%2Fodd%20dir%20%26%20more%2Frun.html');
  });

  // At k6's default 10s period even a 12-second run reports "not enough data" and writes nothing.
  it('shortens the aggregation period so a short run still produces a report', () => {
    expect(htmlReportOutputArg('/tmp/run.html')).toContain('period=1s');
  });

  // The dashboard otherwise binds a fixed 127.0.0.1:5665, which stops a second concurrent run.
  it('disables the dashboard HTTP server', () => {
    expect(htmlReportOutputArg('/tmp/run.html')).toContain('port=-1');
  });
});
