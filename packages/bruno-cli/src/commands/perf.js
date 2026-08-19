const fs = require('fs');
const os = require('os');
const path = require('path');
const chalk = require('chalk');
const Table = require('cli-table3');
const {
  buildK6FlowScript,
  DEFAULT_ROW_MODE,
  NO_REQUESTS_ERROR,
  summarizeFailures,
  phaseBreakdown,
  createEndpointStats,
  recordEndpointPoint,
  endpointSummaries,
  endpointLimits,
  createCheckStats,
  recordCheckPoint,
  checkSummaries,
  targetHostsOf
} = require('@usebruno/perf');
const { readDataFile, resolveDataFilePath, readGitContext } = require('@usebruno/perf/node');
const { getEnvVars } = require('../utils/bru');
const { parseEnvironment } = require('@usebruno/filestore');
const { createCollectionJsonFromPathname, getCollectionFormat } = require('../utils/collection');
const { readPerfFlowFile, resolveFlows, resolveSetup, setupVarNamesOf, compareToBaseline } = require('../utils/perf');
const { runK6Script } = require('../utils/k6-runner');
const makePerfJUnitOutput = require('../reporters/perf-junit');
const constants = require('../constants');

const command = 'perf <filename>';
const desc = 'Run a perf test flow (.perf-flow.json) and fail on a breached threshold';

const builder = (yargs) =>
  yargs
    .positional('filename', { describe: 'Path to the .perf-flow.json file', type: 'string' })
    .option('env', { describe: 'Environment variables', type: 'string' })
    .option('data-file', {
      describe: 'CSV/JSON row pool; overrides the path saved in the test',
      type: 'string'
    })
    .option('vus', { describe: 'Override the configured virtual users', type: 'number' })
    .option('duration', { describe: 'Override the configured duration, in seconds', type: 'number' })
    .option('reporter-json', { describe: 'Write the run summary to a JSON file', type: 'string' })
    .option('reporter-html', {
      describe: 'Write k6\'s own dashboard as a standalone HTML report',
      type: 'string'
    })
    .option('reporter-junit', {
      describe: 'Write the run as JUnit XML, which CI systems ingest without configuration',
      type: 'string'
    })
    .option('baseline', {
      describe: 'A --reporter-json file from an earlier run; fail when this run regressed against it',
      type: 'string'
    })
    .option('baseline-tolerance', {
      describe: 'How much worse than the baseline is still a pass, in percent',
      type: 'number',
      default: 10
    })
    .example('$0 perf checkout.perf-flow.json --env prod', 'Run a saved perf test against the prod environment')
    .example('$0 perf api.perf-flow.json --vus 200 --duration 120', 'Override the saved load for this run')
    .example('$0 perf api.perf-flow.json --reporter-json out.json', 'Emit a machine-readable summary for CI')
    .example('$0 perf api.perf-flow.json --reporter-html report.html', 'Save a shareable HTML report of the run')
    .example('$0 perf api.perf-flow.json --baseline baseline.json', 'Fail when the run regressed against a pinned baseline')
    .example('$0 perf api.perf-flow.json --reporter-junit results.xml', 'Emit JUnit XML for a CI test report');

const loadEnvironment = (collectionPath, envName) => {
  if (!envName) return {};

  for (const format of ['yml', 'bru']) {
    const envPath = path.join(collectionPath, 'environments', `${envName}.${format}`);
    if (fs.existsSync(envPath)) {
      return getEnvVars(parseEnvironment(fs.readFileSync(envPath, 'utf8'), { format }));
    }
  }

  throw new Error(`Environment "${envName}" not found in ${path.join(collectionPath, 'environments')}`);
};

const printBaseline = ({ resolvedPath, baseline, p95Delta, errorRatePoints, regressed }, tolerance) => {
  const recordedAt = baseline.startedAt ? new Date(baseline.startedAt).toISOString() : 'an earlier run';
  console.log(chalk.cyan('\nAgainst baseline') + chalk.dim(` ${path.basename(resolvedPath)}, recorded ${recordedAt}`));

  // A baseline whose p95 was zero yields no ratio; saying so beats printing "0%".
  const p95Change = p95Delta === null
    ? chalk.dim('no ratio to form')
    : `${p95Delta > 0 ? '+' : ''}${(p95Delta * 100).toFixed(1)}%`;
  const allowance = chalk.dim(`allowed +${(tolerance * 100).toFixed(0)}%`);
  console.log(`  p95          ${regressed ? chalk.red(p95Change) : chalk.green(p95Change)}   ${allowance}`);
  console.log(
    `  error rate   ${errorRatePoints > 0 ? '+' : ''}${(errorRatePoints * 100).toFixed(2)} pts   `
    + chalk.dim('reported only — maxErrorRate gates this absolutely')
  );

  console.log(
    regressed
      ? chalk.red(`REGRESSED — p95 is more than the ${(tolerance * 100).toFixed(0)}% slower this baseline allows`)
      : chalk.green(`Within ${(tolerance * 100).toFixed(0)}% of the baseline`)
  );
};

/**
 * What this run measured. Printed above the numbers because it qualifies all of them — a p95 means
 * nothing without knowing which environment produced it, and a CI log is read long after the run.
 */
const printContext = ({ environmentName, targets, git }) => {
  const parts = [`env: ${environmentName || 'none'}`];
  if (targets.length) parts.push(`targets: ${targets.join(', ')}`);
  if (git) {
    // A commit recorded against a modified tree does not describe what ran, so the state travels with it.
    parts.push(`commit: ${git.commit}${git.branch ? ` (${git.branch})` : ''}${git.dirty ? ' +uncommitted' : ''}`);
  }
  console.log(chalk.dim(parts.join('  |  ')));
};

const printSummary = ({ summary, thresholds, thresholdsFailed }) => {
  const table = new Table({ head: ['Metric', 'Value', 'Threshold'], style: { head: ['cyan'] } });
  const p95Breached = summary.p95Ms > thresholds.p95Ms;
  const errorBreached = summary.errorRate > thresholds.maxErrorRate;

  table.push(
    ['Requests', summary.requestCount, ''],
    ['Min', `${summary.minMs.toFixed(0)} ms`, ''],
    ['Avg', `${summary.avgMs.toFixed(0)} ms`, ''],
    // Beside the average, where the distance between the two is the reading: far apart means a tail is
    // dragging the mean, and the median is what a typical request actually cost.
    ['p50', `${summary.p50Ms.toFixed(0)} ms`, ''],
    [
      'p95',
      p95Breached ? chalk.red(`${summary.p95Ms.toFixed(0)} ms`) : chalk.green(`${summary.p95Ms.toFixed(0)} ms`),
      `< ${thresholds.p95Ms} ms`
    ],
    ['p99', `${summary.p99Ms.toFixed(0)} ms`, ''],
    ['Max', `${summary.maxMs.toFixed(0)} ms`, ''],
    [
      'Error rate',
      errorBreached
        ? chalk.red(`${(summary.errorRate * 100).toFixed(2)}%`)
        : chalk.green(`${(summary.errorRate * 100).toFixed(2)}%`),
      `< ${(thresholds.maxErrorRate * 100).toFixed(2)}%`
    ],
    ['Peak concurrency', summary.peakConcurrentRequests, ''],
    ['Throughput', summary.requestsPerSecond === null ? '—' : `${summary.requestsPerSecond.toFixed(1)} req/s`, '']
  );

  console.log(`\n${table.toString()}\n`);

  // Printed above the verdict on purpose: a dropping run is most misleading when it passed, and a
  // pipeline reading only the last line would take that pass at face value.
  if (summary.droppedIterations > 0) {
    console.log(
      chalk.yellow(
        `WARNING — k6 could not start ${summary.droppedIterations} scheduled iteration(s). This run delivered less load than it was configured for, so the figures above are a floor rather than a measurement.`
      )
    );
  }

  console.log(thresholdsFailed ? chalk.red('FAILED — thresholds breached') : chalk.green('PASSED'));
};

/**
 * Where the average request's time went. A p95 says how slow, never which part was slow — and the
 * same figure means opposite things depending on whether it sat in the target's processing or in
 * acquiring a connection to it.
 */
const printPhases = (phaseMeans) => {
  const breakdown = phaseBreakdown(phaseMeans);
  if (!breakdown) return;

  console.log(chalk.cyan('\nWhere the time went') + chalk.dim(` (mean of ${breakdown.totalMeanMs.toFixed(0)} ms)`));
  for (const segment of breakdown.segments) {
    const share = `${(segment.share * 100).toFixed(0)}%`.padStart(4);
    console.log(`  ${share}  ${segment.label.padEnd(11)} ${segment.meanMs.toFixed(1).padStart(8)} ms`);
  }

  const blocked = breakdown.segments.find((segment) => segment.field === 'blockedMs');
  if (blocked && blocked.share >= 0.15) {
    console.log(
      chalk.yellow(
        `  Note: thresholds measure the request itself (${breakdown.requestMeanMs.toFixed(0)} ms), so the connection time above is not counted in the p95 verdict.`
      )
    );
  }
};

/**
 * Each endpoint against its own limit. k6's exit code says a threshold broke but not which, so
 * without this a pipeline log leaves whoever reads it to re-run the test locally to find out.
 */
const printEndpoints = (endpoints) => {
  if (!endpoints.length) return;

  const table = new Table({
    head: ['Endpoint', 'Requests', 'p95', 'Errors', 'Limit'],
    style: { head: ['cyan'] },
    colAligns: ['left', 'right', 'right', 'right', 'left']
  });

  for (const { endpoint, summary, limits, p95Breached, errorBreached, breached } of endpoints) {
    const limitText = [
      Number.isFinite(limits.p95Ms) ? `p95 < ${limits.p95Ms} ms` : null,
      Number.isFinite(limits.maxErrorRate) ? `errors < ${(limits.maxErrorRate * 100).toFixed(2)}%` : null
    ].filter(Boolean).join(' · ');

    const p95Text = `${summary.p95Ms.toFixed(0)} ms`;
    const errorText = `${(summary.errorRate * 100).toFixed(2)}%`;

    table.push([
      breached ? chalk.red(endpoint) : endpoint,
      summary.requestCount,
      p95Breached ? chalk.red(p95Text) : p95Text,
      errorBreached ? chalk.red(errorText) : errorText,
      limitText || chalk.dim('none set')
    ]);
  }

  console.log(chalk.cyan('\nEndpoints'));
  console.log(table.toString());
};

/**
 * Every assertion's outcome. k6's own summary prints check names but not the endpoint they were
 * asserted against, so with the same assertion declared on two endpoints its stderr cannot say which
 * one broke — and a pipeline log is the one place nobody can go back and look interactively.
 *
 * Printed only once there is a declaration to confirm or a failure to name: every step emits the
 * built-in 5xx check, so an unconditional table would restate the error rate for every run.
 */
const printAssertions = (checks, hasDeclaredAssertions) => {
  if (!checks.length || !(hasDeclaredAssertions || checks.some((check) => check.failed > 0))) return;

  const table = new Table({
    head: ['Endpoint', 'Assertion', 'Passed', 'Failed', 'Pass rate'],
    style: { head: ['cyan'] },
    colAligns: ['left', 'left', 'right', 'right', 'right']
  });

  for (const { endpoint, check, passed, failed, passRate } of checks) {
    const rate = `${(passRate * 100).toFixed(2)}%`;
    table.push([
      endpoint,
      failed > 0 ? chalk.red(check) : check,
      passed,
      failed > 0 ? chalk.red(failed) : failed,
      failed > 0 ? chalk.red(rate) : chalk.green(rate)
    ]);
  }

  console.log(chalk.cyan('\nAssertions'));
  console.log(table.toString());
};

/**
 * Why the failed requests failed. An error rate on its own sends whoever reads the CI log back to
 * reproduce the run locally to find out whether it was a 401, a 500, or a connection refused.
 */
const printFailures = (failures) => {
  if (!failures.length) return;

  console.log(chalk.red('\nFailures'));
  for (const failure of failures) {
    console.log(`  ${chalk.red(`${failure.count}×`)} ${failure.reason}${failure.errorCode ? chalk.dim(` (k6 ${failure.errorCode})`) : ''}`);
    for (const endpoint of failure.endpoints) {
      console.log(chalk.dim(`      ${String(endpoint.count).padStart(4)}  ${endpoint.method} ${endpoint.endpoint}`));
    }
  }
};

const handler = async (argv) => {
  try {
    const collectionPath = process.cwd();
    if (!getCollectionFormat(collectionPath)) {
      console.error(chalk.red('Run this command from within a collection directory.'));
      process.exit(constants.EXIT_STATUS.ERROR_NOT_IN_COLLECTION);
    }

    const { flows, setup, config: savedConfig } = readPerfFlowFile(argv.filename);
    const collection = createCollectionJsonFromPathname(collectionPath);
    const envVariables = loadEnvironment(collectionPath, argv.env);

    // CLI flags win over what the app saved, so one committed test can be re-pointed per pipeline.
    const config = {
      ...savedConfig,
      ...(argv.vus ? { vus: argv.vus } : {}),
      ...(argv.duration ? { durationSeconds: argv.duration } : {})
    };
    const thresholds = { p95Ms: 500, maxErrorRate: 0.01, ...(config.thresholds || {}) };

    // Resolved against the collection, which is also this command's working directory — stated
    // explicitly so a relative path in the saved test means the same thing here as it does in the app.
    const dataFilePath = resolveDataFilePath(argv.dataFile || config.dataFile?.path, collectionPath);
    const dataFile = dataFilePath ? readDataFile(dataFilePath) : null;

    const resolvedSetup = await resolveSetup({
      setup,
      collection,
      envVariables,
      runtimeVariables: {},
      processEnvVars: process.env
    });

    const resolvedFlows = await resolveFlows({
      flows,
      collection,
      envVariables,
      runtimeVariables: {},
      processEnvVars: process.env,
      dataColumns: dataFile ? dataFile.columns : [],
      setupVarNames: setupVarNamesOf(setup)
    });

    const dataSource = dataFile
      ? {
          jsonPath: path.join(os.tmpdir(), `bruno-k6-data-${process.pid}-${Date.now()}.json`),
          mode: config.dataFile?.mode || DEFAULT_ROW_MODE,
          rows: dataFile.rows
        }
      : null;

    const scriptContent = buildK6FlowScript({ flows: resolvedFlows, config: { ...config, thresholds }, dataSource, setup: resolvedSetup });

    const runStartedAt = Date.now();
    console.log(chalk.yellow(`Running ${flows.length} flow(s) from ${path.basename(argv.filename)}...`));
    if (resolvedSetup.steps.length) {
      console.log(chalk.dim(`Setup: ${resolvedSetup.steps.length} request(s) run once before the load`));
    }
    if (dataFile) console.log(chalk.dim(`Data file: ${dataFile.rows.length} rows (${dataFile.columns.join(', ')})`));

    // k6 writes nothing at all when the report's directory does not exist — no error, no warning — so
    // `--reporter-html reports/run.html` in a fresh workspace would silently produce no artifact.
    const requestedReportPath = argv.reporterHtml ? path.resolve(argv.reporterHtml) : null;
    if (requestedReportPath) fs.mkdirSync(path.dirname(requestedReportPath), { recursive: true });

    const { thresholdsFailed, summary, metrics, htmlReportPath } = await runK6Script({
      scriptContent,
      dataSource,
      htmlReportPath: requestedReportPath
    });
    const failures = summarizeFailures(metrics);

    const statsByEndpoint = createEndpointStats();
    const checksByEndpoint = createCheckStats();
    for (const point of metrics) {
      recordEndpointPoint(statsByEndpoint, point);
      recordCheckPoint(checksByEndpoint, point);
    }
    const endpoints = endpointSummaries(statsByEndpoint, endpointLimits(resolvedFlows));
    const checks = checkSummaries(checksByEndpoint);
    const hasDeclaredAssertions = resolvedFlows.some((flow) => flow.steps.some((step) => step.assertions?.length));

    // What this run measured, as distinct from how hard it pushed. A pipeline archiving these files
    // otherwise cannot tell two environments apart, and the difference between two of them reads as a
    // regression in one system.
    const context = {
      environmentName: argv.env || null,
      targets: targetHostsOf(resolvedFlows.flatMap((flow) => flow.steps)),
      git: await readGitContext(collectionPath)
    };

    const writeJUnit = (extra) => {
      if (!argv.reporterJunit) return;
      const junitPath = path.resolve(argv.reporterJunit);
      fs.mkdirSync(path.dirname(junitPath), { recursive: true });
      makePerfJUnitOutput(
        {
          source: path.basename(argv.filename),
          summary,
          thresholds,
          endpoints,
          checks,
          context,
          durationMs: Date.now() - runStartedAt,
          tolerance: argv.baselineTolerance / 100,
          ...extra
        },
        junitPath
      );
      console.log(chalk.dim(`JUnit XML written to ${junitPath}`));
    };

    // Reported before the throw, not after: k6 exits 0 when every iteration threw before its first
    // request, so a pipeline handed no file at all sees "no tests ran" where it should see a failure.
    if (summary.requestCount === 0) {
      writeJUnit({ error: NO_REQUESTS_ERROR });
      throw new Error(NO_REQUESTS_ERROR);
    }

    // Built into the same shape a stored run record has, so one comparison serves the panel and CI alike.
    const baselineComparison = argv.baseline
      ? compareToBaseline({
          baselinePath: argv.baseline,
          current: { summary, context },
          tolerance: argv.baselineTolerance / 100
        })
      : null;

    printContext(context);
    printSummary({ summary, thresholds, thresholdsFailed });
    // Beside the run's own verdict rather than below the tables: both answer "did this pass", and a
    // pipeline log separates them by thirty lines otherwise.
    if (baselineComparison) printBaseline(baselineComparison, argv.baselineTolerance / 100);
    printEndpoints(endpoints);
    printAssertions(checks, hasDeclaredAssertions);
    printPhases(summary.phaseMeans);
    printFailures(failures);

    // Reported either way: k6 writes the report itself and says nothing when it doesn't, so a pipeline
    // that archives the file would otherwise fail on a path that was never created.
    if (requestedReportPath) {
      console.log(
        htmlReportPath
          ? chalk.dim(`HTML report written to ${htmlReportPath}`)
          : chalk.yellow(`k6 wrote no HTML report to ${requestedReportPath}. It skips the report for a run too short to aggregate into periods.`)
      );
    }

    writeJUnit({ baselineComparison });

    if (argv.reporterJson) {
      fs.writeFileSync(
        argv.reporterJson,
        JSON.stringify(
          {
            source: argv.filename,
            verdict: thresholdsFailed ? 'failed' : 'passed',
            context,
            // `startedAt` is what makes this file usable as a --baseline later: the comparison reports
            // which run it was measured against.
            startedAt: runStartedAt,
            thresholds,
            summary,
            endpoints,
            checks,
            failures
          },
          null,
          2
        )
      );
      console.log(chalk.dim(`Summary written to ${argv.reporterJson}`));
    }

    // A baseline regression fails the pipeline for the same reason a breached threshold does: the run
    // completed and the target is worse than it was promised to be.
    process.exit(thresholdsFailed || baselineComparison?.regressed ? constants.EXIT_STATUS.ERROR_FAILED_COLLECTION : 0);
  } catch (error) {
    console.error(chalk.red(error.message));
    process.exit(constants.EXIT_STATUS.ERROR_GENERIC);
  }
};

module.exports = { command, desc, builder, handler };
