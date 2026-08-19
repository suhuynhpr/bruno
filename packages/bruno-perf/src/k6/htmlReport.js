/**
 * The `--out` argument that makes k6 write a standalone HTML report of the run.
 *
 * k6's own web dashboard can export itself as a single self-contained file — verified against k6
 * v2.2.0: ~166 KB, two inline scripts, and no external reference but a `data:` URI favicon. That is a
 * shareable artifact this feature otherwise has no equivalent for, and it costs one flag rather than a
 * reporting layer of our own.
 *
 * Both hosts build the argument from here because all three parameters are load-bearing and none of
 * them is obvious from the k6 docs; derived twice, one host silently produces no report or refuses to
 * start a second run.
 */

/**
 * The dashboard aggregates into fixed periods and refuses to render a report from too few of them —
 * "The test run was short, report generation was skipped (not enough data)". At k6's default 10s
 * period that skip covers runs well past a minute: measured against k6 v2.2.0, an 8-second and even a
 * 12-second run produced nothing. At 1s the same 12-second run exports a report, and so does a
 * 2-second one. So the caveat is a consequence of the default period, not a floor on run length.
 */
const REPORT_PERIOD = '1s';

/**
 * Left at its default the dashboard also binds an HTTP server on 127.0.0.1:5665. Bruno runs one test
 * per open tab, so a fixed port means the second concurrent run cannot start. `-1` disables the server
 * outright — verified against k6 v2.2.0, the report is still written.
 */
const NO_DASHBOARD_SERVER_PORT = '-1';

/**
 * The path is percent-encoded because k6 parses these parameters as a URL query: an unencoded `&` in
 * the path would terminate the `export` value and the report would be written somewhere else, or not
 * at all. Verified against k6 v2.2.0: k6 decodes it, so a path containing spaces and an `&` lands
 * exactly where it was asked to.
 */
const htmlReportOutputArg = (filePath) =>
  `web-dashboard=period=${REPORT_PERIOD}&export=${encodeURIComponent(filePath)}&port=${NO_DASHBOARD_SERVER_PORT}`;

module.exports = { htmlReportOutputArg, REPORT_PERIOD };
