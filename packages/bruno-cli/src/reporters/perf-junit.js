const os = require('os');
const fs = require('fs');
const xmlbuilder = require('xmlbuilder');

/**
 * A perf run as JUnit XML.
 *
 * `--reporter-json` is Bruno's own shape, so a pipeline has to be taught to read it. Every CI system
 * ingests JUnit without being told, which is what turns a perf run from a log someone reads into a
 * result the pipeline displays, trends, and blames.
 *
 * Written separately from `reporters/junit.js` rather than through it: that reporter maps a collection
 * run's per-request test results, and a perf run has none of those fields. Feeding it one would mean
 * fabricating `assertionResults` entries to carry numbers they were never meant to hold. The conventions
 * are shared — same element names, same `failure` shape, same `xmlbuilder` — the mapping is not.
 */

/**
 * One suite, with the group carried on each case's `@classname`.
 *
 * JUnit consumers group a suite's cases by classname, so this is what makes a dashboard show
 * "Thresholds", "Endpoints", "Assertions" and "Baseline" as separate sections. Emitting a suite per
 * group instead would repeat the run's properties four times and split one run across four rows.
 */
const GROUPS = {
  thresholds: 'Thresholds',
  endpoints: 'Endpoints',
  assertions: 'Assertions',
  baseline: 'Baseline'
};

const formatMs = (value) => `${value.toFixed(0)} ms`;
const formatPercent = (value) => `${(value * 100).toFixed(2)}%`;

const testcase = ({ name, group, failureMessage }) => {
  // No `@time`: a perf run measures requests, not checks, so there is no honest per-case duration to
  // report. The suite carries the run's real elapsed time instead.
  const entry = { '@name': name, '@classname': group };
  if (failureMessage) entry.failure = [{ '@type': 'failure', '@message': failureMessage }];
  return entry;
};

/** The run-wide limits k6 was given, which are what its exit code reports on. */
const thresholdCases = ({ summary, thresholds }) => [
  testcase({
    name: `p95 under ${thresholds.p95Ms} ms`,
    group: GROUPS.thresholds,
    failureMessage:
      summary.p95Ms > thresholds.p95Ms
        ? `p95 was ${formatMs(summary.p95Ms)}, over the ${thresholds.p95Ms} ms limit`
        : null
  }),
  testcase({
    name: `error rate under ${formatPercent(thresholds.maxErrorRate)}`,
    group: GROUPS.thresholds,
    failureMessage:
      summary.errorRate > thresholds.maxErrorRate
        ? `error rate was ${formatPercent(summary.errorRate)}, over the ${formatPercent(thresholds.maxErrorRate)} limit`
        : null
  })
];

/**
 * One case per limit an endpoint actually declared.
 *
 * An endpoint with no limit contributes nothing: it was measured, not judged, and a passing case for it
 * would tell a dashboard that something was checked when nothing was.
 */
const endpointCases = (endpoints) =>
  endpoints.flatMap(({ endpoint, summary, limits, p95Breached, errorBreached }) => {
    const cases = [];

    if (Number.isFinite(limits.p95Ms)) {
      cases.push(testcase({
        name: `${endpoint} — p95 under ${limits.p95Ms} ms`,
        group: GROUPS.endpoints,
        failureMessage: p95Breached
          ? `p95 was ${formatMs(summary.p95Ms)} over ${summary.requestCount} requests, past its ${limits.p95Ms} ms limit`
          : null
      }));
    }

    if (Number.isFinite(limits.maxErrorRate)) {
      cases.push(testcase({
        name: `${endpoint} — error rate under ${formatPercent(limits.maxErrorRate)}`,
        group: GROUPS.endpoints,
        failureMessage: errorBreached
          ? `error rate was ${formatPercent(summary.errorRate)} over ${summary.requestCount} requests, past its ${formatPercent(limits.maxErrorRate)} limit`
          : null
      }));
    }

    return cases;
  });

/**
 * One case per assertion, including the built-in check every step emits.
 *
 * A check that ran and passed is a real result, and a pipeline reading this file is entitled to the full
 * inventory of what was verified rather than only what broke.
 */
const assertionCases = (checks) =>
  checks.map(({ endpoint, check, passed, failed, total, passRate }) =>
    testcase({
      name: `${endpoint} — ${check}`,
      group: GROUPS.assertions,
      failureMessage: failed > 0
        ? `${failed} of ${total} evaluations failed (${formatPercent(passRate)} passed)`
        : null
    })
  );

const baselineCases = (baselineComparison, tolerance) => {
  if (!baselineComparison) return [];

  const { p95Delta, regressed } = baselineComparison;
  const asPercent = (value) => `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`;

  return [
    testcase({
      name: `p95 within ${(tolerance * 100).toFixed(0)}% of the baseline`,
      group: GROUPS.baseline,
      failureMessage: regressed
        ? `p95 moved ${asPercent(p95Delta)} against the baseline, past the ${(tolerance * 100).toFixed(0)}% allowed`
        : null
    })
  ];
};

/**
 * What the run was pointed at, as suite properties.
 *
 * A p95 in a dashboard means nothing without them: the same test against staging and against production
 * produces two unrelated numbers, and a CI page that cannot tell them apart invites the comparison the
 * history table already refuses to make.
 */
const contextProperties = (context) => {
  if (!context) return null;

  const properties = [
    { '@name': 'environment', '@value': context.environmentName || 'none' },
    { '@name': 'targets', '@value': context.targets?.length ? context.targets.join(', ') : 'unknown' }
  ];

  if (context.git) {
    properties.push({ '@name': 'commit', '@value': context.git.commit });
    if (context.git.branch) properties.push({ '@name': 'branch', '@value': context.git.branch });
    // A commit recorded against a modified tree does not describe what ran, so the state travels with it.
    properties.push({ '@name': 'workingTreeClean', '@value': String(!context.git.dirty) });
  }

  return { property: properties };
};

/**
 * The JUnit document for a perf run.
 *
 * `error` is for a run that could not produce readings at all — k6 exits 0 when every iteration threw
 * before its first request, so without a case for it a pipeline sees a file with no failures and reads
 * the run as a pass on zero traffic. The existing collection reporter marks that same situation with
 * `@errors`, and this follows it.
 */
const perfJUnitReport = ({ source, summary, thresholds, endpoints = [], checks = [], baselineComparison, tolerance, context, durationMs, error }) => {
  const properties = contextProperties(context);

  const cases = error
    ? [testcase({ name: 'The run produced readings', group: GROUPS.thresholds })]
    : [
        ...thresholdCases({ summary, thresholds }),
        ...endpointCases(endpoints),
        ...assertionCases(checks),
        ...baselineCases(baselineComparison, tolerance)
      ];

  if (error) {
    cases[0].error = [{ '@type': 'error', '@message': error }];
  }

  const suite = {
    '@name': source,
    '@errors': error ? 1 : 0,
    '@failures': cases.filter((entry) => entry.failure).length,
    '@skipped': 0,
    '@tests': cases.length,
    '@timestamp': new Date(Date.now() - (durationMs || 0)).toISOString().split('Z')[0],
    '@hostname': os.hostname(),
    '@time': ((durationMs || 0) / 1000).toFixed(3)
  };

  if (properties) suite.properties = properties;
  suite.testcase = cases;

  return { testsuites: { testsuite: [suite] } };
};

const makePerfJUnitOutput = (report, outputPath) => {
  fs.writeFileSync(outputPath, xmlbuilder.create(perfJUnitReport(report)).end({ pretty: true }));
};

module.exports = makePerfJUnitOutput;
module.exports.perfJUnitReport = perfJUnitReport;
