const { capacityCurvePoints } = require('./capacityCurve');
const { compareRuns } = require('./runRecord');
const { failureTimelineSeries } = require('./failureTimeline');

/**
 * The evidence report: run history turned into a standalone HTML document that states what was
 * measured, what broke, and what to do about it.
 *
 * Built to be handed to the team that owns the API: every claim in the findings section points at
 * a number in the tables below it, the document carries its own context (environment, hosts,
 * commit, time), and it opens anywhere — no scripts, no external assets, prints cleanly.
 */

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const round = (value) => (Number.isFinite(value) ? Math.round(value) : null);
const percent = (rate) => (Number.isFinite(rate) ? `${(rate * 100).toFixed(2)}%` : '—');
const ms = (value) => (Number.isFinite(value) ? `${Math.round(value)} ms` : '—');

const levelUnitOf = (runs) => ((runs?.[0]?.config?.loadModel || 'vus') === 'rate' ? 'req/s' : 'VUs');

const newestMeasuredRun = (runs = []) => runs.find((run) => run.summary?.requestCount > 0) || null;

/** Share of the average request spent in each k6 phase, as fractions of their sum. */
const phaseShares = (phaseMeans) => {
  if (!phaseMeans) return null;
  const total = Object.values(phaseMeans).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  if (total <= 0) return null;
  const share = (key) => (phaseMeans[key] || 0) / total;
  return {
    waiting: share('waitingMs'),
    connectionSetup: share('blockedMs') + share('connectingMs') + share('tlsMs'),
    receiving: share('receivingMs')
  };
};

/**
 * What the numbers say and what to do about it, as {severity, finding, recommendation} entries.
 *
 * Each rule states only what its inputs support: the capacity rule reads the curve, the phase rule
 * reads where request time went, the failure rules read the recorded reasons and their timing. A
 * report with no data in some area simply says nothing about it rather than guessing.
 */
const deriveFindings = ({ runs = [], thresholds = {}, baseline = null }) => {
  const findings = [];
  const unit = levelUnitOf(runs);
  const points = capacityCurvePoints(runs);
  const newest = newestMeasuredRun(runs);

  const p95Limit = Number(thresholds.p95Ms);
  const errorLimit = Number(thresholds.maxErrorRate);
  const breachIndex = points.findIndex(
    (point) =>
      (Number.isFinite(p95Limit) && point.p95Ms > p95Limit)
      || (Number.isFinite(errorLimit) && point.errorRate > errorLimit)
  );

  if (breachIndex >= 0) {
    const breach = points[breachIndex];
    const lastHealthy = breachIndex > 0 ? points[breachIndex - 1] : null;
    const what
      = Number.isFinite(p95Limit) && breach.p95Ms > p95Limit
        ? `p95 reaches ${round(breach.p95Ms)} ms (limit ${round(p95Limit)} ms)`
        : `error rate reaches ${percent(breach.errorRate)} (limit ${percent(errorLimit)})`;
    findings.push({
      severity: 'high',
      finding: `Limits are first exceeded at ${breach.level} ${unit}: ${what}.`,
      recommendation: lastHealthy
        ? `Current capacity is about ${lastHealthy.level} ${unit} (p95 ${round(lastHealthy.p95Ms)} ms there). Size production traffic against that number, and re-run this same ladder after each optimization to move it.`
        : 'Even the lowest measured level breaches the limits — profile a single request before scaling load any further.'
    });
  } else if (points.length >= 2) {
    findings.push({
      severity: 'info',
      finding: `All measured levels (${points.map((point) => point.level).join(', ')} ${unit}) stay within the declared limits.`,
      recommendation: 'Raise the load until the curve bends — capacity is only known once a level breaches.'
    });
  }

  const shares = phaseShares(newest?.summary?.phaseMeans);
  if (shares) {
    if (shares.waiting > 0.7) {
      findings.push({
        severity: 'high',
        finding: `Server processing accounts for ${(shares.waiting * 100).toFixed(0)}% of request time in the latest run — connection setup and transfer are negligible.`,
        recommendation: 'Optimize the server side of these endpoints: handler work, database queries, and upstream calls. Network tuning will not move these numbers.'
      });
    } else if (shares.connectionSetup > 0.3) {
      findings.push({
        severity: 'medium',
        finding: `Connection setup (blocked + connect + TLS) accounts for ${(shares.connectionSetup * 100).toFixed(0)}% of request time.`,
        recommendation: 'Enable keep-alive between gateway and upstream and reuse connections — the cost is being paid per request instead of per connection.'
      });
    } else if (shares.receiving > 0.3) {
      findings.push({
        severity: 'medium',
        finding: `Response transfer accounts for ${(shares.receiving * 100).toFixed(0)}% of request time.`,
        recommendation: 'Reduce response payload size or enable compression — the server answers quickly but the body dominates.'
      });
    }
  }

  const topFailure = newest?.failures?.[0];
  if (topFailure) {
    const worstEndpoints = (topFailure.endpoints || [])
      .slice(0, 3)
      .map((entry) => entry.endpoint)
      .join(', ');
    const isGatewayExhaustion = [502, 503, 504].includes(topFailure.status);
    findings.push({
      severity: 'high',
      finding: `${topFailure.count}× ${topFailure.reason}${worstEndpoints ? `, concentrated on: ${worstEndpoints}` : ''}.`,
      recommendation: isGatewayExhaustion
        ? 'The gateway is exhausting its upstream: raise the upstream worker and connection pools (and the database pool behind them), and read the gateway error log at the burst window below for the exact refusal.'
        : topFailure.status
          ? 'Inspect the recorded response sample for this endpoint — the server is answering, but with an error.'
          : 'These requests never completed — check client and gateway timeouts before blaming the application.'
    });

    const { rows } = failureTimelineSeries(newest.failureTimeline || { bySecond: {} });
    const failingSeconds = rows.filter((row) => Object.values(row.counts).some((count) => count > 0));
    if (rows.length > 0 && failingSeconds.length > 0 && failingSeconds.length <= rows.length / 3) {
      findings.push({
        severity: 'medium',
        finding: `Failures are bursty: they land in ${failingSeconds.length} of ${rows.length} seconds rather than spreading across the run.`,
        recommendation: 'This is a capacity cliff, not a steadily flaky endpoint — correlate the burst seconds with the concurrency chart to read the level the system falls over at.'
      });
    }
  }

  if (newest && baseline && baseline.runUid !== newest.runUid) {
    const delta = compareRuns(newest, baseline, 'p95Ms');
    if (delta !== null && Math.abs(delta) >= 0.05) {
      findings.push({
        severity: delta > 0 ? 'medium' : 'info',
        finding: `p95 is ${Math.abs(delta * 100).toFixed(0)}% ${delta > 0 ? 'slower' : 'faster'} than the pinned baseline run.`,
        recommendation: delta > 0
          ? 'Something regressed since the baseline was pinned — bisect the deploys between the two runs.'
          : 'The optimization since the baseline is measurable — pin this run as the new baseline to defend the gain.'
      });
    }
  }

  return findings;
};

/** A minimal inline SVG line chart of p95 against load level, with the limit as a dashed line. */
const capacitySvg = (points, p95Limit, unit) => {
  if (points.length < 2) return '';
  const width = 640;
  const height = 180;
  const pad = { left: 46, right: 16, top: 12, bottom: 24 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxY = Math.max(...points.map((point) => point.p95Ms), Number.isFinite(p95Limit) ? p95Limit : 0) * 1.1;
  const x = (index) => pad.left + (points.length === 1 ? 0 : (index / (points.length - 1)) * plotW);
  const y = (value) => pad.top + plotH - (value / maxY) * plotH;

  const line = points.map((point, index) => `${x(index).toFixed(1)},${y(point.p95Ms).toFixed(1)}`).join(' ');
  const dots = points
    .map(
      (point, index) =>
        `<circle cx="${x(index).toFixed(1)}" cy="${y(point.p95Ms).toFixed(1)}" r="3.5" fill="#d97706" />`
        + `<text x="${x(index).toFixed(1)}" y="${height - 6}" text-anchor="middle" font-size="11" fill="#666">${escapeHtml(point.level)} ${escapeHtml(unit)}</text>`
        + `<text x="${x(index).toFixed(1)}" y="${(y(point.p95Ms) - 8).toFixed(1)}" text-anchor="middle" font-size="11" fill="#333">${round(point.p95Ms)}</text>`
    )
    .join('');
  const limitLine = Number.isFinite(p95Limit) && p95Limit < maxY
    ? `<line x1="${pad.left}" y1="${y(p95Limit).toFixed(1)}" x2="${width - pad.right}" y2="${y(p95Limit).toFixed(1)}" stroke="#dc2626" stroke-dasharray="5 4" stroke-width="1" />`
      + `<text x="${width - pad.right}" y="${(y(p95Limit) - 5).toFixed(1)}" text-anchor="end" font-size="11" fill="#dc2626">limit ${round(p95Limit)} ms</text>`
    : '';

  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="p95 latency by load level">
    <text x="12" y="${pad.top + 10}" font-size="11" fill="#666" transform="rotate(-90 12 ${pad.top + 60})">p95 (ms)</text>
    ${limitLine}
    <polyline points="${line}" fill="none" stroke="#d97706" stroke-width="2" />
    ${dots}
  </svg>`;
};

const severityBadge = (severity) => `<span class="badge badge-${escapeHtml(severity)}">${escapeHtml(severity)}</span>`;

const contextLine = (context) => {
  if (!context) return 'Context not recorded';
  const parts = [
    `Environment: ${context.environmentName || 'none selected'}`,
    context.targets?.length ? `Hosts: ${context.targets.join(', ')}` : null,
    context.git ? `Commit: ${context.git.commit}${context.git.dirty ? ' (uncommitted changes)' : ''}` : null
  ];
  return parts.filter(Boolean).map(escapeHtml).join(' · ');
};

const runRow = (run, unit) => {
  const s = run.summary || {};
  return `<tr>
    <td>${escapeHtml(new Date(run.startedAt).toLocaleString())}</td>
    <td class="verdict-${escapeHtml(run.verdict)}">${escapeHtml(run.verdict)}</td>
    <td>${escapeHtml(run.config?.loadModel === 'rate' ? `${run.config?.targetRate} req/s` : `${run.config?.vus} ${unit}`)}</td>
    <td>${escapeHtml(run.config?.durationSeconds)}s</td>
    <td>${s.requestCount ?? '—'}</td>
    <td>${Number.isFinite(s.requestsPerSecond) ? s.requestsPerSecond.toFixed(1) : '—'}</td>
    <td>${ms(s.p50Ms)}</td>
    <td>${ms(s.p95Ms)}</td>
    <td>${ms(s.p99Ms)}</td>
    <td>${ms(s.maxMs)}</td>
    <td>${percent(s.errorRate)}</td>
    <td>${escapeHtml(run.context?.environmentName || '—')}</td>
  </tr>`;
};

const endpointRows = (endpoints) =>
  endpoints
    .map(
      (entry) => `<tr class="${entry.breached ? 'row-breached' : ''}">
        <td>${escapeHtml(entry.endpoint)}</td>
        <td>${entry.summary?.requestCount ?? '—'}</td>
        <td>${ms(entry.summary?.p50Ms)}</td>
        <td>${ms(entry.summary?.p95Ms)}${Number.isFinite(entry.limits?.p95Ms) ? ` <span class="muted">(limit ${round(entry.limits.p95Ms)})</span>` : ''}</td>
        <td>${percent(entry.summary?.errorRate)}</td>
        <td>${entry.breached ? 'breached' : 'ok'}</td>
      </tr>`
    )
    .join('');

const failureRows = (failures) =>
  failures
    .map(
      (reason) => `<tr>
        <td>${reason.count}</td>
        <td>${escapeHtml(reason.reason)}</td>
        <td>${(reason.endpoints || []).map((entry) => `${escapeHtml(entry.endpoint)} (${entry.count})`).join(', ')}</td>
      </tr>`
    )
    .join('');

const buildAnalysisReportHtml = ({ itemName, generatedAt, runs = [], baseline = null, thresholds = {} }) => {
  const unit = levelUnitOf(runs);
  const points = capacityCurvePoints(runs);
  const newest = newestMeasuredRun(runs);
  const findings = deriveFindings({ runs, thresholds, baseline });

  const findingsHtml = findings.length
    ? findings
      .map(
        (entry) => `<div class="finding">
          ${severityBadge(entry.severity)}
          <div>
            <p class="finding-text">${escapeHtml(entry.finding)}</p>
            <p class="finding-rec">→ ${escapeHtml(entry.recommendation)}</p>
          </div>
        </div>`
      )
      .join('')
    : '<p class="muted">Not enough data for findings yet — run the test at more than one load level.</p>';

  const capacityHtml = points.length >= 2
    ? `<table>
        <thead><tr><th>Load</th><th>p95</th><th>Error rate</th><th>Verdict</th><th>Measured</th></tr></thead>
        <tbody>${points
    .map(
      (point) => `<tr>
            <td>${escapeHtml(point.level)} ${escapeHtml(unit)}</td>
            <td>${ms(point.p95Ms)}</td>
            <td>${percent(point.errorRate)}</td>
            <td class="verdict-${escapeHtml(point.verdict)}">${escapeHtml(point.verdict)}</td>
            <td>${escapeHtml(new Date(point.startedAt).toLocaleString())}</td>
          </tr>`
    )
    .join('')}</tbody>
      </table>
      ${capacitySvg(points, Number(thresholds.p95Ms), unit)}`
    : '<p class="muted">The capacity table needs comparable runs at two or more load levels.</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(itemName)} — performance report</title>
<style>
  body { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; color: #1f2328; margin: 2rem auto; max-width: 860px; padding: 0 1rem; line-height: 1.5; }
  h1 { font-size: 1.4rem; margin-bottom: 0.2rem; }
  h2 { font-size: 1.05rem; margin-top: 2rem; border-bottom: 1px solid #d0d7de; padding-bottom: 0.3rem; }
  table { border-collapse: collapse; width: 100%; margin: 0.75rem 0; font-size: 0.85rem; }
  th, td { border: 1px solid #d0d7de; padding: 0.35rem 0.5rem; text-align: left; }
  th { background: #f6f8fa; }
  .muted { color: #656d76; font-size: 0.85rem; }
  .subtitle { color: #656d76; font-size: 0.85rem; margin-top: 0; }
  .verdict-passed { color: #1a7f37; }
  .verdict-failed, .verdict-error { color: #cf222e; }
  .verdict-cancelled { color: #656d76; }
  .row-breached td { background: #fff1f0; }
  .finding { display: flex; gap: 0.6rem; align-items: flex-start; padding: 0.6rem 0; border-bottom: 1px dashed #d0d7de; }
  .finding-text { margin: 0; font-weight: 600; }
  .finding-rec { margin: 0.15rem 0 0; }
  .badge { flex-shrink: 0; font-size: 0.7rem; font-weight: 700; text-transform: uppercase; padding: 0.1rem 0.45rem; border-radius: 999px; margin-top: 0.15rem; }
  .badge-high { background: #ffebe9; color: #cf222e; }
  .badge-medium { background: #fff8c5; color: #7d4e00; }
  .badge-info { background: #ddf4ff; color: #0969da; }
  svg { max-width: 100%; height: auto; margin: 0.5rem 0; }
  @media print { body { margin: 0.5rem; } }
</style>
</head>
<body>
  <h1>${escapeHtml(itemName)} — performance report</h1>
  <p class="subtitle">Generated ${escapeHtml(new Date(generatedAt).toLocaleString())} · ${contextLine(newest?.context)}</p>

  <h2>Findings and next steps</h2>
  ${findingsHtml}

  <h2>Capacity by load level</h2>
  ${capacityHtml}

  ${newest?.endpoints?.length
    ? `<h2>Endpoints — latest run</h2>
      <table>
        <thead><tr><th>Endpoint</th><th>Requests</th><th>p50</th><th>p95</th><th>Errors</th><th>Verdict</th></tr></thead>
        <tbody>${endpointRows(newest.endpoints)}</tbody>
      </table>`
    : newest
      ? `<h2>Endpoints — latest run</h2>
      <p class="muted">This run was recorded before per-endpoint detail was kept, so its per-API readings are gone with the run's metric stream. Runs recorded from now on carry each endpoint's request count, p50/p95, error rate, and failure reasons — re-run the test to capture them.</p>`
      : ''}

  ${newest?.failures?.length
    ? `<h2>Failures — latest run</h2>
      <table>
        <thead><tr><th>Count</th><th>Reason</th><th>Endpoints</th></tr></thead>
        <tbody>${failureRows(newest.failures)}</tbody>
      </table>`
    : ''}

  <h2>Run history</h2>
  <table>
    <thead><tr><th>When</th><th>Verdict</th><th>Load</th><th>Duration</th><th>Requests</th><th>req/s</th><th>p50</th><th>p95</th><th>p99</th><th>max</th><th>Errors</th><th>Env</th></tr></thead>
    <tbody>${runs.map((run) => runRow(run, unit)).join('')}</tbody>
  </table>

  <p class="muted">Thresholds in force: p95 &lt; ${escapeHtml(round(Number(thresholds.p95Ms)) ?? '—')} ms, error rate &lt; ${escapeHtml(percent(Number(thresholds.maxErrorRate)))}. Comparable runs share an environment and target hosts; the capacity table keeps the latest run per load level.</p>
</body>
</html>`;
};

module.exports = { deriveFindings, buildAnalysisReportHtml };
