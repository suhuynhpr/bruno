/**
 * The k6 metrics worth pulling out of `--out json=-`.
 *
 * k6 streams a point per metric per request, most of which nothing here reads; both host runners
 * (electron's IPC bridge and the CLI's) filter against this set before anything else sees a point.
 * It lives here, in the package that folds those points, because the two runners are otherwise
 * independent — a metric added to one filter and not the other is silently absent from that host's
 * summary, which reads as the target not producing it.
 *
 * - `http_req_duration` — every latency figure and the histogram.
 * - `http_req_failed` — the error rate, and the tags carrying each failure's reason.
 * - `http_reqs` — the request sparklines.
 * - `vus` — peak concurrency. Untagged by scenario, so it is only ever run-wide.
 * - `dropped_iterations` — iterations an arrival-rate scenario could not start. Tagged by scenario.
 * - `checks` — each assertion's outcome, tagged with the check's name and its endpoint (see checkStats).
 * - the phase metrics — where each request's time went (see phaseStats).
 */
const { PHASE_FIELD_BY_METRIC } = require('../phaseStats');

/**
 * The metrics whose individual points feed a chart, and so are worth keeping in the renderer's
 * capped point buffer.
 *
 * The phase metrics are deliberately excluded. They are consumed only as run-long totals, and there
 * are six of them per request — left in, they would take five of every six slots in a fixed-size
 * buffer and evict the duration points the charts are drawn from.
 */
const CHARTED_METRICS = new Set(['http_req_duration', 'http_reqs', 'vus']);

const METRICS_OF_INTEREST = new Set([
  'http_req_duration',
  'http_req_failed',
  'http_reqs',
  'vus',
  'dropped_iterations',
  'checks',
  ...Object.keys(PHASE_FIELD_BY_METRIC)
]);

// k6 puts every request the setup phase issues in this group, and gives it no `scenario` tag.
const SETUP_GROUP = '::setup';

/**
 * Whether a point describes the once-per-run setup phase rather than the load under test.
 *
 * The login `setup()` performs emits the same http_req_* metrics a measured request does, so left in
 * it lands in the run's counts, percentiles and per-endpoint table. That is misleading in both
 * directions: it inflates nothing meaningfully (one request among thousands) while presenting the
 * login as an endpoint whose p95 is its single unloaded sample — a number that says nothing about
 * capacity. Both hosts drop these before anything accumulates them.
 *
 * It also cannot be routed: setup points carry no `scenario` tag, so the flows path would file them
 * under the run-wide bucket and fold them into the merged run summary.
 */
const isSetupPhaseMetric = (tags) => tags?.group === SETUP_GROUP;

module.exports = { METRICS_OF_INTEREST, CHARTED_METRICS, SETUP_GROUP, isSetupPhaseMetric };
