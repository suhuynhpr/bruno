const os = require('os');
const path = require('path');
const fs = require('fs/promises');
const { ipcMain, app, dialog } = require('electron');
const { spawn, execFile } = require('child_process');
const { uuid } = require('../utils/common');
const {
  buildK6Script,
  buildK6FlowScript,
  scenarioKeyForFlow,
  METRICS_OF_INTEREST,
  isSetupPhaseMetric,
  htmlReportOutputArg,
  parseSampleLine,
  parseFailureLine,
  DEFAULT_ROW_MODE
} = require('@usebruno/perf');
const { readDataFile, resolveDataFilePath, readGitContext } = require('@usebruno/perf/node');
const perfRunsStore = require('../store/perf-runs');

// k6's documented exit code for "the run finished but at least one threshold was breached".
const THRESHOLD_FAILURE_EXIT_CODE = 99;

const runningTests = new Map();
// Safety net for crash/kill scenarios where a test's own cleanup never runs — tracked
// separately from runningTests so temp files are still removed after the process exits.
const writtenTempPaths = new Set();

const detectK6 = () =>
  new Promise((resolve) => {
    const probe = os.platform() === 'win32' ? 'where' : 'which';
    execFile(probe, ['k6'], (error, stdout) => {
      if (error || !stdout?.trim()) {
        return resolve({ available: false, path: null, version: null });
      }
      const binPath = stdout.trim().split(/\r?\n/)[0];
      execFile(binPath, ['version'], (versionError, versionOut) => {
        resolve({
          available: true,
          path: binPath,
          version: versionError ? null : versionOut.trim()
        });
      });
    });
  });

// On Windows, killing a process spawned without `shell: true` still needs the
// whole tree torn down via taskkill; SIGTERM alone can leave k6 workers orphaned.
const killK6Process = (child) => {
  if (os.platform() === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    return;
  }
  child.kill('SIGTERM');
};

// One renderer update per flush instead of one per point. At 100 VUs k6 emits thousands of points a
// second, and a webContents.send + Redux dispatch for each spends the renderer's whole budget on
// plumbing — the UI froze under exactly the load the feature exists to measure. 200ms keeps the
// charts visibly live (5 updates/s) while bounding the message rate regardless of load.
const POINT_FLUSH_INTERVAL_MS = 200;

// k6 `--out json=-` emits one JSON object per line; only `Point` entries carry values.
const parseMetricLines = (buffer, onPoint) => {
  const lines = buffer.split('\n');
  const remainder = lines.pop() ?? '';

  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type !== 'Point' || !METRICS_OF_INTEREST.has(entry.metric)) continue;
    if (isSetupPhaseMetric(entry.data?.tags)) continue;
    onPoint({
      metric: entry.metric,
      value: entry.data?.value,
      time: entry.data?.time,
      tags: entry.data?.tags
    });
  }

  return remainder;
};

const fileExists = (filePath) => fs.access(filePath).then(() => true, () => false);

const removeTempFile = async (tempPath) => {
  writtenTempPaths.delete(tempPath);
  await fs.rm(tempPath, { force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {});
};

/**
 * Reads the row pool and stages it as JSON next to the generated script, which loads it through
 * k6's `SharedArray`. The file is re-read on every run, so editing the pool between runs takes
 * effect without touching the test.
 *
 * `expectedColumns` are the column names the renderer already baked into the script's templates;
 * if the file changed underneath since then, failing here beats silently sending "undefined" as
 * a request value for the whole run.
 */
const prepareDataSource = (dataFile) => {
  const resolvedPath = resolveDataFilePath(dataFile?.path, dataFile?.collectionPath);
  if (!resolvedPath) return null;

  const { columns, rows } = readDataFile(resolvedPath);
  const missing = (dataFile.expectedColumns || []).filter((name) => !columns.includes(name));
  if (missing.length) {
    throw new Error(
      `Data file no longer has the column${missing.length > 1 ? 's' : ''} ${missing.map((c) => `"${c}"`).join(', ')} the request references. Reload the data file and try again.`
    );
  }

  return {
    jsonPath: path.join(os.tmpdir(), `bruno-k6-data-${uuid()}.json`),
    mode: dataFile.mode || DEFAULT_ROW_MODE,
    content: JSON.stringify(rows),
    columns,
    rowCount: rows.length
  };
};

/**
 * Shared k6 process lifecycle: write the script, spawn k6, stream metrics through `onPoints` in
 * batches, and report completion on `doneChannel` — the single-request and multi-flow run paths
 * only differ in how the script is generated and how a batch of points is routed.
 */
const runK6Script = async (mainWindow, { scriptContent, dataSource, htmlReport, onPoints, doneChannel, logChannel, sampleChannel, failureChannel }) => {
  const { available, path: k6Path } = await detectK6();
  if (!available) {
    throw new Error('k6 is not installed. Install it from https://k6.io/docs/get-started/installation/');
  }

  const testUid = uuid();
  const scriptPath = path.join(os.tmpdir(), `bruno-k6-${testUid}.js`);
  // The script embeds resolved request headers, which may include Authorization/API-key
  // values — restrict it to the current user for the (brief) time it sits on disk.
  await fs.writeFile(scriptPath, scriptContent, { encoding: 'utf8', mode: 0o600 });
  writtenTempPaths.add(scriptPath);

  // The row pool can hold credentials too, so it gets the same owner-only staging as the script.
  if (dataSource) {
    await fs.writeFile(dataSource.jsonPath, dataSource.content, { encoding: 'utf8', mode: 0o600 });
    writtenTempPaths.add(dataSource.jsonPath);
  }

  // Deliberately outside the per-run cleanup below: the report is the one artifact meant to outlive
  // the run, since it exists to be saved after the fact. Unlike the script and the row pool it holds
  // only metrics and tag values, so there is nothing in it to get off disk promptly. It is still
  // registered for the quit-time sweep.
  const reportPath = htmlReport ? path.join(os.tmpdir(), `bruno-k6-report-${testUid}.html`) : null;
  if (reportPath) writtenTempPaths.add(reportPath);

  const k6Args = ['run', '--quiet', '--out', 'json=-'];
  if (reportPath) k6Args.push('--out', htmlReportOutputArg(reportPath));
  const child = spawn(k6Path, [...k6Args, scriptPath]);
  const testState = { child, scriptPath, cancelled: false };
  runningTests.set(testUid, testState);

  let stdoutRemainder = '';
  let stderrOutput = '';
  let stderrRemainder = '';

  let pendingPoints = [];
  const flushPoints = () => {
    if (!pendingPoints.length) return;
    const points = pendingPoints;
    pendingPoints = [];
    onPoints(testUid, points);
  };
  const flushTimer = setInterval(flushPoints, POINT_FLUSH_INTERVAL_MS);
  // The timer must not keep the process alive on its own — the run's close clears it, but a spawn
  // that never reaches close (and jest, which waits for a drained event loop) should not hang on it.
  flushTimer.unref?.();

  child.stdout.on('data', (chunk) => {
    stdoutRemainder = parseMetricLines(stdoutRemainder + chunk.toString(), (point) => pendingPoints.push(point));
  });

  // k6 writes its own diagnostics here — a per-iteration exception, a threshold summary, a
  // deprecation warning. They were only ever read to build the failure message, so a run that
  // exited 0 discarded everything k6 had to say about it. Forwarded line by line instead, with the
  // buffer still accumulated for that failure message.
  child.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    stderrOutput += text;

    const lines = (stderrRemainder + text).split('\n');
    stderrRemainder = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      // A failing response carries a whole request and response too, and it is read for a different
      // question than the representative sample, so it travels separately rather than being told apart
      // downstream by which fields happen to be set.
      const failure = parseFailureLine(line);
      if (failure && failureChannel) {
        mainWindow.webContents.send(failureChannel, { testUid, failure });
        continue;
      }
      // A sample carries a whole request and response, so it goes to its own channel rather than into the
      // run log — left in, one line would fill the log's window and push out k6's actual diagnostics.
      const sample = parseSampleLine(line);
      if (sample && sampleChannel) {
        mainWindow.webContents.send(sampleChannel, { testUid, sample });
        continue;
      }
      if (logChannel) mainWindow.webContents.send(logChannel, { testUid, line: line.trimEnd() });
    }
  });

  const cleanup = async () => {
    clearInterval(flushTimer);
    runningTests.delete(testUid);
    await removeTempFile(scriptPath);
    if (dataSource) await removeTempFile(dataSource.jsonPath);
  };

  child.on('error', async (error) => {
    await cleanup();
    mainWindow.webContents.send(doneChannel, { testUid, exitCode: null, cancelled: false, error: error.message });
  });

  child.on('close', async (exitCode) => {
    // The tail of the stream first: the renderer summarises its stats the moment `done` lands, so a
    // point still sitting in the buffer would be missing from the recorded run.
    flushPoints();
    await cleanup();
    if (stderrRemainder.trim() && logChannel) {
      mainWindow.webContents.send(logChannel, { testUid, line: stderrRemainder.trimEnd() });
    }
    if (logChannel) mainWindow.webContents.send(logChannel, { testUid, line: `k6 exited with code ${exitCode}` });
    mainWindow.webContents.send(doneChannel, {
      testUid,
      exitCode,
      cancelled: testState.cancelled,
      // Only when k6 actually wrote it: it skips generation for a run too short to aggregate, and a
      // path pointing at nothing would offer the reader a save button that cannot produce a file.
      reportPath: reportPath && (await fileExists(reportPath)) ? reportPath : null,
      // k6 exits 99 when a threshold is breached. That is the test's verdict, not a runner
      // failure, so it travels as its own flag — reporting it as `error` would read as "the run
      // broke" when the run in fact completed and told us the target missed its SLO.
      thresholdsFailed: exitCode === THRESHOLD_FAILURE_EXIT_CODE && !testState.cancelled,
      // A user-cancelled run also exits non-zero; that is not a failure either.
      error: testState.cancelled || exitCode === 0 || exitCode === THRESHOLD_FAILURE_EXIT_CODE
        ? null
        : stderrOutput.trim() || `k6 exited with code ${exitCode}`
    });
  });

  return { testUid };
};

const runK6 = (mainWindow, request, config) => {
  const dataSource = prepareDataSource(config?.dataFile);

  return runK6Script(mainWindow, {
    scriptContent: buildK6Script({ request, config, dataSource }),
    dataSource,
    htmlReport: Boolean(config?.htmlReport),
    onPoints: (testUid, points) => mainWindow.webContents.send('main:k6-metric', { testUid, points }),
    doneChannel: 'main:k6-done',
    logChannel: 'main:k6-log',
    sampleChannel: 'main:k6-sample'
  });
};

const runK6Flows = async (mainWindow, flows, config) => {
  if (!Array.isArray(flows) || !flows.length) {
    throw new Error('At least one flow is required to run Perf Test Flows.');
  }

  const scenarioToFlowUid = new Map(flows.map((flow, index) => [scenarioKeyForFlow(flow, index), flow.uid]));
  const dataSource = prepareDataSource(config?.dataFile);

  return runK6Script(mainWindow, {
    scriptContent: buildK6FlowScript({ flows, config, dataSource, setup: config?.setup }),
    dataSource,
    htmlReport: Boolean(config?.htmlReport),
    onPoints: (testUid, points) => {
      const pointsByFlow = new Map();
      // k6's `vus` gauge isn't tagged per scenario — it's one aggregate across every
      // scenario running concurrently, so it's reported as a test-wide metric instead.
      const globalPoints = [];
      for (const point of points) {
        const flowUid = scenarioToFlowUid.get(point.tags?.scenario);
        if (!flowUid) {
          globalPoints.push(point);
          continue;
        }
        const bucket = pointsByFlow.get(flowUid);
        if (bucket) bucket.push(point);
        else pointsByFlow.set(flowUid, [point]);
      }
      for (const [flowUid, flowPoints] of pointsByFlow) {
        mainWindow.webContents.send('main:k6-flow-metric', { testUid, flowUid, points: flowPoints });
      }
      if (globalPoints.length) {
        mainWindow.webContents.send('main:k6-flow-global-metric', { testUid, points: globalPoints });
      }
    },
    doneChannel: 'main:k6-flows-done',
    logChannel: 'main:k6-flows-log',
    sampleChannel: 'main:k6-flows-sample',
    failureChannel: 'main:k6-flows-failure'
  });
};

/**
 * Writes this item's run history to a file the user picks. Exported as JSON rather than the
 * summary table's CSV shape so nested per-flow results survive, and so the file can be diffed or
 * fed to a script that gates on a regression.
 */
const exportPerfRuns = async ({ pathname, defaultFileName }) => {
  const runs = perfRunsStore.getRuns(pathname);
  if (!runs.length) {
    throw new Error('No runs to export yet — run the test at least once.');
  }

  const { canceled, filePath } = await dialog.showSaveDialog({
    defaultPath: defaultFileName,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { exported: false, filePath: null };

  await fs.writeFile(filePath, JSON.stringify({ source: pathname, runs }, null, 2), 'utf8');
  return { exported: true, filePath };
};

/**
 * Writes the renderer-built analysis report to a file the user picks. The renderer builds the
 * HTML because everything in it — run history, baseline, thresholds — already lives in its state;
 * this side only owns the dialog and the disk.
 */
const exportPerfAnalysis = async ({ html, defaultFileName }) => {
  if (typeof html !== 'string' || !html.length) {
    throw new Error('Nothing to export yet — run the test at least once.');
  }

  const { canceled, filePath } = await dialog.showSaveDialog({
    defaultPath: defaultFileName,
    filters: [{ name: 'HTML', extensions: ['html'] }]
  });
  if (canceled || !filePath) return { exported: false, filePath: null };

  await fs.writeFile(filePath, html, 'utf8');
  return { exported: true, filePath };
};

/**
 * Merges runs from an exported JSON file into this item's history — how history follows a
 * collection to another machine, since the store is per-machine while the collection is a folder.
 * Existing runUids are kept as-is; the merged set is re-ordered by start time so the history
 * table's newest-first comparisons stay truthful.
 */
const importPerfRuns = async ({ pathname }) => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths?.length) return { imported: 0, runs: perfRunsStore.getRuns(pathname) };

  const parsed = JSON.parse(await fs.readFile(filePaths[0], 'utf8'));
  const incoming = Array.isArray(parsed?.runs) ? parsed.runs : Array.isArray(parsed) ? parsed : parsed?.runUid ? [parsed] : [];
  const valid = incoming.filter((run) => run && typeof run === 'object' && run.runUid && Number.isFinite(run.startedAt));
  if (!valid.length) {
    throw new Error('The file carries no run records — expected an export from Run History.');
  }

  const existing = perfRunsStore.getRuns(pathname);
  const known = new Set(existing.map((run) => run.runUid));
  const added = valid.filter((run) => !known.has(run.runUid));
  const merged = [...existing, ...added].sort((a, b) => a.startedAt - b.startedAt);

  perfRunsStore.clearRuns(pathname);
  for (const run of merged) perfRunsStore.addRun(pathname, run);

  return { imported: added.length, runs: perfRunsStore.getRuns(pathname) };
};

/** Writes one run's record to a file the user picks — the single-run counterpart of exportPerfRuns. */
const exportPerfRun = async ({ run, defaultFileName }) => {
  if (!run || typeof run !== 'object' || !run.runUid) {
    throw new Error('Nothing to export — this run carries no record.');
  }

  const { canceled, filePath } = await dialog.showSaveDialog({
    defaultPath: defaultFileName,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { exported: false, filePath: null };

  await fs.writeFile(filePath, JSON.stringify(run, null, 2), 'utf8');
  return { exported: true, filePath };
};

/**
 * Copies the run's HTML report to a file the user picks.
 *
 * Copied rather than moved: the panel keeps pointing at the report for the run it belongs to, so
 * saving it once must not stop the reader saving it again somewhere else.
 */
const savePerfReport = async ({ reportPath, defaultFileName }) => {
  if (!reportPath || !(await fileExists(reportPath))) {
    throw new Error('That run\'s report is no longer on disk. Run the test again to produce a new one.');
  }

  const { canceled, filePath } = await dialog.showSaveDialog({
    defaultPath: defaultFileName,
    filters: [{ name: 'HTML', extensions: ['html'] }]
  });
  if (canceled || !filePath) return { saved: false, filePath: null };

  await fs.copyFile(reportPath, filePath);
  return { saved: true, filePath };
};

const cancelK6 = async (testUid) => {
  const running = runningTests.get(testUid);
  if (!running) return { cancelled: false };
  running.cancelled = true;
  killK6Process(running.child);
  return { cancelled: true };
};

const registerPerfTestIpc = (mainWindow) => {
  ipcMain.handle('renderer:check-k6', () => detectK6());
  ipcMain.handle('renderer:run-k6', (event, request, config) => runK6(mainWindow, request, config));
  ipcMain.handle('renderer:run-k6-flows', (event, flows, config) => runK6Flows(mainWindow, flows, config));
  ipcMain.handle('renderer:cancel-k6', (event, testUid) => cancelK6(testUid));
  ipcMain.handle('renderer:get-perf-runs', (event, pathname) => perfRunsStore.getRuns(pathname));
  ipcMain.handle('renderer:save-perf-run', (event, pathname, run) => perfRunsStore.addRun(pathname, run));
  ipcMain.handle('renderer:clear-perf-runs', (event, pathname) => {
    perfRunsStore.clearRuns(pathname);
    return [];
  });
  ipcMain.handle('renderer:get-perf-baseline', (event, pathname) => perfRunsStore.getBaseline(pathname));
  ipcMain.handle('renderer:set-perf-baseline', (event, pathname, run) => perfRunsStore.setBaseline(pathname, run));
  ipcMain.handle('renderer:export-perf-runs', (event, { pathname, defaultFileName }) =>
    exportPerfRuns({ pathname, defaultFileName })
  );
  ipcMain.handle('renderer:export-perf-analysis', (event, { html, defaultFileName }) =>
    exportPerfAnalysis({ html, defaultFileName })
  );
  ipcMain.handle('renderer:export-perf-run', (event, { run, defaultFileName }) =>
    exportPerfRun({ run, defaultFileName })
  );
  ipcMain.handle('renderer:import-perf-runs', (event, { pathname }) => importPerfRuns({ pathname }));
  ipcMain.handle('renderer:save-perf-report', (event, { reportPath, defaultFileName }) =>
    savePerfReport({ reportPath, defaultFileName })
  );
  // The renderer records which commit a run was measured at, and only the main process can read it.
  ipcMain.handle('renderer:read-git-context', (event, pathname) => readGitContext(pathname));
  ipcMain.handle('renderer:read-perf-data-file', (event, filePath, collectionPath) => {
    const { columns, rows } = readDataFile(resolveDataFilePath(filePath, collectionPath));
    // Only the shape reaches the renderer — the rows themselves may hold credentials and are
    // needed solely in the main process, where they are staged for k6.
    return { columns, rowCount: rows.length, preview: rows.slice(0, 3) };
  });

  // Safety net: a killed/crashed main process skips each test's own cleanup, which would
  // otherwise leave a script holding resolved request headers (e.g. Authorization), or a row
  // pool holding credentials, on disk.
  app.on('will-quit', () => {
    for (const tempPath of writtenTempPaths) {
      require('fs').rmSync(tempPath, { force: true });
    }
  });
};

module.exports = registerPerfTestIpc;
module.exports.detectK6 = detectK6;
module.exports.runK6 = runK6;
module.exports.savePerfReport = savePerfReport;
module.exports.runK6Flows = runK6Flows;
module.exports.cancelK6 = cancelK6;
module.exports.parseMetricLines = parseMetricLines;
module.exports.exportPerfRuns = exportPerfRuns;
