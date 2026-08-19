const { EventEmitter } = require('events');
const { Readable } = require('stream');

jest.mock('fs/promises', () => ({
  writeFile: jest.fn().mockResolvedValue(undefined),
  rm: jest.fn().mockResolvedValue(undefined),
  copyFile: jest.fn().mockResolvedValue(undefined),
  // Rejecting by default means "no report on disk", which is the state after a run that did not ask
  // for one — the tests that expect a report resolve it explicitly.
  access: jest.fn().mockRejectedValue(new Error('ENOENT'))
}));

jest.mock('child_process', () => ({
  spawn: jest.fn(),
  execFile: jest.fn()
}));

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() },
  app: { on: jest.fn() },
  dialog: { showSaveDialog: jest.fn() }
}));

jest.mock('../store/perf-runs', () => ({
  getRuns: jest.fn(() => []),
  addRun: jest.fn(),
  clearRuns: jest.fn()
}));

jest.mock('../utils/common', () => ({ uuid: jest.fn(() => 'test-uid-1') }));
// The script builders are stubbed — their output is covered in bruno-perf — but
// `scenarioKeyForFlow` is the real one, because these tests assert that a k6 `scenario` tag routes
// back to the right flow, and a stub would let the two sides drift apart unnoticed.
jest.mock('@usebruno/perf', () => ({
  buildK6Script: jest.fn(() => 'generated-script'),
  buildK6FlowScript: jest.fn(() => 'generated-flow-script'),
  scenarioKeyForFlow: jest.requireActual('@usebruno/perf').scenarioKeyForFlow,
  // The real set, not a stub: which metrics survive the stream filter is exactly what these tests
  // assert on, so a stub here would let the filter drift from the metrics the app actually consumes.
  METRICS_OF_INTEREST: jest.requireActual('@usebruno/perf').METRICS_OF_INTEREST,
  isSetupPhaseMetric: jest.requireActual('@usebruno/perf').isSetupPhaseMetric,
  // The real one: the parameters it encodes are what decide whether k6 writes a report at all, and a
  // stub would let this host's invocation drift from the CLI's.
  htmlReportOutputArg: jest.requireActual('@usebruno/perf').htmlReportOutputArg,
  // The real one: whether a stderr line is a sample or a diagnostic is exactly what these tests assert
  // the split on, and a stub would let the two drift.
  parseSampleLine: jest.requireActual('@usebruno/perf').parseSampleLine,
  // Likewise: a failing response and a plain diagnostic arrive on the same stream, so the split between
  // them is behaviour under test rather than something to stub out.
  parseFailureLine: jest.requireActual('@usebruno/perf').parseFailureLine,
  DEFAULT_ROW_MODE: 'sequential'
}));
jest.mock('@usebruno/perf/node', () => ({
  readDataFile: jest.fn(),
  // The real one: where a relative data-file path resolves to is the behaviour under test in the run
  // paths, and a stub would let the app's resolution drift from the CLI's.
  resolveDataFilePath: jest.requireActual('@usebruno/perf/node').resolveDataFilePath,
  readGitContext: jest.fn().mockResolvedValue(null)
}));

const fs = require('fs/promises');
const { spawn } = require('child_process');
const { dialog } = require('electron');
const perfRunsStore = require('../store/perf-runs');
const { parseMetricLines, runK6, runK6Flows, cancelK6, exportPerfRuns, savePerfReport } = require('./perf-test');

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

const makeFakeChild = () => {
  const child = new EventEmitter();
  child.stdout = new Readable({ read() {} });
  child.stderr = new Readable({ read() {} });
  child.kill = jest.fn();
  child.pid = 4242;
  return child;
};

describe('parseMetricLines', () => {
  it('parses complete lines and returns the incomplete remainder', () => {
    const points = [];
    const remainder = parseMetricLines(
      '{"type":"Point","metric":"http_reqs","data":{"value":1,"time":"t1"}}\n{"type":"Point","metric":"vus","data',
      (p) => points.push(p)
    );

    expect(points).toEqual([{ metric: 'http_reqs', value: 1, time: 't1', tags: undefined }]);
    expect(remainder).toBe('{"type":"Point","metric":"vus","data');
  });

  it('ignores metrics not in the tracked set', () => {
    const points = [];
    parseMetricLines('{"type":"Point","metric":"iterations","data":{"value":1}}\n', (p) => points.push(p));
    expect(points).toEqual([]);
  });

  // A dropped iteration is the signal that the run delivered less load than it was asked for. It
  // reaches the renderer through this filter, so leaving it out reports a saturated run as a clean
  // one at a throughput it never achieved.
  it('keeps dropped_iterations, which the summary needs to qualify the load it measured', () => {
    const points = [];
    parseMetricLines(
      '{"type":"Point","metric":"dropped_iterations","data":{"value":3,"tags":{"scenario":"flow_0_a"}}}\n',
      (p) => points.push(p)
    );

    expect(points).toEqual([{ metric: 'dropped_iterations', value: 3, time: undefined, tags: { scenario: 'flow_0_a' } }]);
  });

  // The login setup() performs emits the same metrics a measured request does. Left in, it lands in
  // the run's counts and per-endpoint table as an endpoint whose p95 is one unloaded sample.
  it('drops a request the setup phase issued, which is scaffolding rather than load', () => {
    const points = [];
    parseMetricLines(
      '{"type":"Point","metric":"http_req_duration","data":{"value":812,"tags":{"group":"::setup","name":"Login"}}}\n',
      (p) => points.push(p)
    );

    expect(points).toEqual([]);
  });

  it('ignores malformed JSON lines without throwing', () => {
    const points = [];
    expect(() => parseMetricLines('not json\n{"type":"Point","metric":"vus","data":{"value":2}}\n', (p) => points.push(p))).not.toThrow();
    expect(points).toEqual([{ metric: 'vus', value: 2, time: undefined, tags: undefined }]);
  });
});

describe('runK6 / cancelK6', () => {
  let mainWindow;

  beforeEach(() => {
    jest.clearAllMocks();
    mainWindow = { webContents: { send: jest.fn() } };
  });

  it('writes the script with owner-only permissions and cleans it up on close', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));

    await runK6(mainWindow, { method: 'GET', url: 'https://example.com' }, {});

    expect(fs.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('bruno-k6-'),
      'generated-script',
      { encoding: 'utf8', mode: 0o600 }
    );

    child.emit('close', 0);
    await flushAsync();

    expect(fs.rm).toHaveBeenCalledWith(expect.stringContaining('bruno-k6-'), { force: true, maxRetries: 3, retryDelay: 200 });
    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-done', {
      testUid: 'test-uid-1',
      exitCode: 0,
      cancelled: false,
      reportPath: null,
      thresholdsFailed: false,
      reportPath: null,
      error: null
    });
  });

  it('throws when k6 is not installed', async () => {
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(new Error('not found')));

    await expect(runK6(mainWindow, { method: 'GET', url: 'https://example.com' }, {})).rejects.toThrow('k6 is not installed');
  });

  it('reports a cancelled run without an error, even though the process exits non-zero', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));

    await runK6(mainWindow, { method: 'GET', url: 'https://example.com' }, {});
    const cancelResult = await cancelK6('test-uid-1');

    expect(cancelResult).toEqual({ cancelled: true });
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');

    child.emit('close', 143);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-done', {
      testUid: 'test-uid-1',
      exitCode: 143,
      cancelled: true,
      reportPath: null,
      thresholdsFailed: false,
      error: null
    });
  });

  it('reports a real failure as an error when the run was not cancelled', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));

    await runK6(mainWindow, { method: 'GET', url: 'https://example.com' }, {});
    child.stderr.emit('data', Buffer.from('boom'));
    child.emit('close', 1);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-done', {
      testUid: 'test-uid-1',
      exitCode: 1,
      cancelled: false,
      reportPath: null,
      thresholdsFailed: false,
      error: 'boom'
    });
  });

  it('reports a threshold breach as a failed verdict rather than a runner error', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));

    await runK6(mainWindow, { method: 'GET', url: 'https://example.com' }, {});
    child.emit('close', 99);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-done', {
      testUid: 'test-uid-1',
      exitCode: 99,
      cancelled: false,
      reportPath: null,
      thresholdsFailed: true,
      error: null
    });
  });

  it('does not report a threshold breach for a run the user cancelled', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));

    await runK6(mainWindow, { method: 'GET', url: 'https://example.com' }, {});
    await cancelK6('test-uid-1');
    child.emit('close', 99);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith(
      'main:k6-done',
      expect.objectContaining({ cancelled: true, thresholdsFailed: false, error: null })
    );
  });

  it('returns cancelled: false for an unknown testUid', async () => {
    const result = await cancelK6('does-not-exist');
    expect(result).toEqual({ cancelled: false });
  });
});

describe('runK6Flows', () => {
  let mainWindow;

  beforeEach(() => {
    jest.clearAllMocks();
    mainWindow = { webContents: { send: jest.fn() } };
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));
  });

  it('routes a scenario-tagged metric to the matching flow', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);

    // A uuid is what the app actually assigns, and its hyphens are stripped from the scenario key.
    const flows = [{ uid: '3f2a1b4c-9d8e-4f7a-b6c5-1e2d3f4a5b6c', name: 'Browse', weightPercent: 100, steps: [] }];
    await runK6Flows(mainWindow, flows, {});

    const { scenarioKeyForFlow } = require('@usebruno/perf');
    const scenario = scenarioKeyForFlow(flows[0], 0);
    child.stdout.emit(
      'data',
      Buffer.from(`{"type":"Point","metric":"http_reqs","data":{"value":1,"tags":{"scenario":"${scenario}"}}}\n`)
    );
    // Points are batched and flushed on an interval; the run's close flushes whatever is pending.
    child.emit('close', 0);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-flow-metric', {
      testUid: 'test-uid-1',
      flowUid: '3f2a1b4c-9d8e-4f7a-b6c5-1e2d3f4a5b6c',
      points: [expect.objectContaining({ metric: 'http_reqs', value: 1 })]
    });
  });

  it('routes an untagged metric (e.g. the global vus gauge) to the global channel', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);

    const flows = [{ uid: 'browse', name: 'Browse', weightPercent: 100, steps: [] }];
    await runK6Flows(mainWindow, flows, {});

    child.stdout.emit('data', Buffer.from('{"type":"Point","metric":"vus","data":{"value":3,"tags":{}}}\n'));
    child.emit('close', 0);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-flow-global-metric', {
      testUid: 'test-uid-1',
      points: [expect.objectContaining({ metric: 'vus', value: 3 })]
    });
  });

  it('reports completion on the flows-specific done channel', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);

    const flows = [{ uid: 'browse', name: 'Browse', weightPercent: 100, steps: [] }];
    await runK6Flows(mainWindow, flows, {});
    child.emit('close', 0);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-flows-done', {
      testUid: 'test-uid-1',
      exitCode: 0,
      cancelled: false,
      reportPath: null,
      thresholdsFailed: false,
      error: null
    });
  });

  it('rejects an empty flows list', async () => {
    await expect(runK6Flows(mainWindow, [], {})).rejects.toThrow(/at least one flow/i);
  });
});

describe('HTML report', () => {
  let mainWindow;

  const startRun = async (config) => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));
    await runK6(mainWindow, { method: 'GET', url: 'https://example.com' }, config);
    return child;
  };

  const k6ArgsOf = () => spawn.mock.calls[0][1];

  beforeEach(() => {
    jest.clearAllMocks();
    fs.access.mockRejectedValue(new Error('ENOENT'));
    mainWindow = { webContents: { send: jest.fn() } };
  });

  // Off by default: a report costs a ~166 KB file per run, and it is the switch rather than the
  // absence of one that should decide whether k6 writes it.
  it('asks k6 for no report unless the run wanted one', async () => {
    await startRun({});

    expect(k6ArgsOf().filter((arg) => arg === '--out')).toHaveLength(1);
    expect(k6ArgsOf().join(' ')).not.toContain('web-dashboard');
  });

  it('asks k6 to export the dashboard to a temp file when the run wanted one', async () => {
    await startRun({ htmlReport: true });

    const dashboardArg = k6ArgsOf().find((arg) => String(arg).startsWith('web-dashboard='));
    expect(dashboardArg).toContain('bruno-k6-report-test-uid-1.html');
    // Both are load-bearing: the default 10s period skips the report on a short run, and the default
    // port binds 5665, which stops a second concurrent run from starting.
    expect(dashboardArg).toContain('period=1s');
    expect(dashboardArg).toContain('port=-1');
  });

  it('reports where the report landed once the run wrote one', async () => {
    const child = await startRun({ htmlReport: true });
    fs.access.mockResolvedValue(undefined);

    child.emit('close', 0);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith(
      'main:k6-done',
      expect.objectContaining({ reportPath: expect.stringContaining('bruno-k6-report-test-uid-1.html') })
    );
  });

  // k6 declines to write a report for a run too short to aggregate, and says nothing about it. A path
  // pointing at no file would offer the reader a save button that cannot produce one.
  it('reports no report when k6 declined to write one', async () => {
    const child = await startRun({ htmlReport: true });

    child.emit('close', 0);
    await flushAsync();

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:k6-done', expect.objectContaining({ reportPath: null }));
  });

  // The script and the row pool are deleted on close because they hold resolved credentials. The
  // report holds only metrics, and it exists to be saved after the run — deleting it with them would
  // leave nothing to save.
  it('leaves the report in place when the run\'s own temp files are cleaned up', async () => {
    const child = await startRun({ htmlReport: true });

    child.emit('close', 0);
    await flushAsync();

    const removed = fs.rm.mock.calls.map(([tempPath]) => tempPath);
    expect(removed.some((tempPath) => tempPath.includes('bruno-k6-report-'))).toBe(false);
    expect(removed.some((tempPath) => tempPath.includes('bruno-k6-test-uid-1.js'))).toBe(true);
  });
});

describe('savePerfReport', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fs.access.mockResolvedValue(undefined);
  });

  it('copies the report to the chosen path', async () => {
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: '/home/me/run.html' });

    await expect(savePerfReport({ reportPath: '/tmp/report.html', defaultFileName: 'run.html' }))
      .resolves.toEqual({ saved: true, filePath: '/home/me/run.html' });
    expect(fs.copyFile).toHaveBeenCalledWith('/tmp/report.html', '/home/me/run.html');
  });

  // Copied rather than moved: the panel keeps pointing at this run's report, so saving it once must
  // not stop the reader saving it again elsewhere.
  it('leaves the original in place so it can be saved again', async () => {
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: '/home/me/run.html' });

    await savePerfReport({ reportPath: '/tmp/report.html', defaultFileName: 'run.html' });

    expect(fs.rm).not.toHaveBeenCalled();
  });

  it('writes nothing when the user dismisses the dialog', async () => {
    dialog.showSaveDialog.mockResolvedValue({ canceled: true, filePath: null });

    await expect(savePerfReport({ reportPath: '/tmp/report.html', defaultFileName: 'run.html' }))
      .resolves.toEqual({ saved: false, filePath: null });
    expect(fs.copyFile).not.toHaveBeenCalled();
  });

  it('explains a report that is no longer on disk rather than failing obscurely', async () => {
    fs.access.mockRejectedValue(new Error('ENOENT'));

    await expect(savePerfReport({ reportPath: '/tmp/gone.html', defaultFileName: 'run.html' }))
      .rejects.toThrow(/no longer on disk/);
  });
});

describe('exportPerfRuns', () => {
  beforeEach(() => {
    perfRunsStore.getRuns.mockReset();
    dialog.showSaveDialog.mockReset();
    fs.writeFile.mockClear();
  });

  it('refuses to export before the test has ever run', async () => {
    perfRunsStore.getRuns.mockReturnValue([]);

    await expect(exportPerfRuns({ pathname: '/c/a.perf-flow.json', defaultFileName: 'a.json' })).rejects.toThrow(
      /No runs to export/
    );
    expect(dialog.showSaveDialog).not.toHaveBeenCalled();
  });

  it('writes the history to the chosen path', async () => {
    const runs = [{ runUid: 'r1', verdict: 'passed' }];
    perfRunsStore.getRuns.mockReturnValue(runs);
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: '/out/history.json' });

    const result = await exportPerfRuns({ pathname: '/c/a.perf-flow.json', defaultFileName: 'a.json' });

    expect(result).toEqual({ exported: true, filePath: '/out/history.json' });
    expect(fs.writeFile).toHaveBeenCalledWith(
      '/out/history.json',
      JSON.stringify({ source: '/c/a.perf-flow.json', runs }, null, 2),
      'utf8'
    );
  });

  it('writes nothing when the user dismisses the save dialog', async () => {
    perfRunsStore.getRuns.mockReturnValue([{ runUid: 'r1' }]);
    dialog.showSaveDialog.mockResolvedValue({ canceled: true, filePath: undefined });

    const result = await exportPerfRuns({ pathname: '/c/a.perf-flow.json', defaultFileName: 'a.json' });

    expect(result).toEqual({ exported: false, filePath: null });
    expect(fs.writeFile).not.toHaveBeenCalled();
  });
});

describe('k6 log forwarding', () => {
  let mainWindow;

  beforeEach(() => {
    jest.clearAllMocks();
    mainWindow = { webContents: { send: jest.fn() } };
    const { execFile } = require('child_process');
    execFile.mockImplementation((cmd, args, cb) => cb(null, '/usr/local/bin/k6\n'));
  });

  const logLines = () =>
    mainWindow.webContents.send.mock.calls
      .filter(([channel]) => channel === 'main:k6-flows-log')
      .map(([, payload]) => payload.line);

  // k6's diagnostics were previously read only to build a failure message, so a run that exited
  // cleanly discarded everything k6 had to say about it.
  it('forwards each complete stderr line as it arrives', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    await runK6Flows(mainWindow, [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [] }], {});

    child.stderr.emit('data', Buffer.from('level=warn msg="something"\nlevel=error msg="boom"\n'));

    expect(logLines()).toEqual(['level=warn msg="something"', 'level=error msg="boom"']);
  });

  it('holds a split line until the rest arrives, rather than emitting half of it', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    await runK6Flows(mainWindow, [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [] }], {});

    child.stderr.emit('data', Buffer.from('level=error msg="par'));
    expect(logLines()).toEqual([]);

    child.stderr.emit('data', Buffer.from('tial"\n'));
    expect(logLines()).toEqual(['level=error msg="partial"']);
  });

  it('flushes an unterminated final line and reports the exit code', async () => {
    const child = makeFakeChild();
    spawn.mockReturnValue(child);
    await runK6Flows(mainWindow, [{ uid: 'f1', name: 'Browse', weightPercent: 100, steps: [] }], {});

    child.stderr.emit('data', Buffer.from('no trailing newline'));
    child.emit('close', 0);
    await new Promise((resolve) => setImmediate(resolve));

    expect(logLines()).toEqual(['no trailing newline', 'k6 exited with code 0']);
  });
});
