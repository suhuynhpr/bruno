const os = require('os');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const { computeSummary, METRICS_OF_INTEREST, isSetupPhaseMetric, htmlReportOutputArg } = require('@usebruno/perf');

// k6's documented exit code for "the run finished but at least one threshold was breached".
const THRESHOLD_FAILURE_EXIT_CODE = 99;

const detectK6 = () =>
  new Promise((resolve) => {
    const probe = os.platform() === 'win32' ? 'where' : 'which';
    execFile(probe, ['k6'], (error, stdout) => {
      if (error || !stdout?.trim()) return resolve({ available: false, path: null });
      resolve({ available: true, path: stdout.trim().split(/\r?\n/)[0] });
    });
  });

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
    onPoint({ metric: entry.metric, value: entry.data?.value, time: entry.data?.time, tags: entry.data?.tags });
  }

  return remainder;
};

/**
 * Runs a generated k6 script to completion and returns the run's verdict plus a summary computed
 * from the streamed metrics.
 *
 * `thresholdsFailed` is kept distinct from `error`: a breached threshold means the run completed
 * and the target missed its SLO, which is exactly the signal CI wants — not a runner crash.
 */
const runK6Script = ({ scriptContent, dataSource, htmlReportPath, onProgress }) =>
  new Promise(async (resolve, reject) => {
    const { available, path: k6Path } = await detectK6();
    if (!available) {
      return reject(new Error('k6 is not installed. Install it from https://k6.io/docs/get-started/installation/'));
    }

    const scriptPath = path.join(os.tmpdir(), `bruno-k6-${process.pid}-${Date.now()}.js`);
    const tempPaths = [scriptPath];

    // The script embeds resolved headers (Authorization, API keys) and the row pool can hold
    // credentials — both are owner-only for the time they sit on disk. The pool is written to the
    // exact path already baked into the script, so the two cannot drift apart.
    fs.writeFileSync(scriptPath, scriptContent, { encoding: 'utf8', mode: 0o600 });
    if (dataSource) {
      fs.writeFileSync(dataSource.jsonPath, JSON.stringify(dataSource.rows), { encoding: 'utf8', mode: 0o600 });
      tempPaths.push(dataSource.jsonPath);
    }

    const cleanup = () => {
      for (const tempPath of tempPaths) {
        fs.rmSync(tempPath, { force: true, maxRetries: 3, retryDelay: 200 });
      }
    };

    const k6Args = ['run', '--quiet', '--out', 'json=-'];
    // Written straight to where the caller asked for it, so the artifact survives this process and
    // whatever the pipeline does with its workspace afterwards.
    if (htmlReportPath) k6Args.push('--out', htmlReportOutputArg(htmlReportPath));

    const child = spawn(k6Path, [...k6Args, scriptPath]);
    const metrics = [];
    let stdoutRemainder = '';
    let stderrOutput = '';

    child.stdout.on('data', (chunk) => {
      stdoutRemainder = parseMetricLines(stdoutRemainder + chunk.toString(), (point) => {
        metrics.push(point);
        onProgress?.(point, metrics.length);
      });
    });
    child.stderr.on('data', (chunk) => {
      stderrOutput += chunk.toString();
    });

    child.on('error', (error) => {
      cleanup();
      reject(error);
    });

    child.on('close', (exitCode) => {
      cleanup();
      const thresholdsFailed = exitCode === THRESHOLD_FAILURE_EXIT_CODE;
      if (exitCode !== 0 && !thresholdsFailed) {
        return reject(new Error(stderrOutput.trim() || `k6 exited with code ${exitCode}`));
      }
      resolve({
        thresholdsFailed,
        summary: computeSummary(metrics),
        metrics,
        // k6 skips the report for a run too short to aggregate, so the caller cannot assume the path
        // it asked for now holds a file.
        htmlReportPath: htmlReportPath && fs.existsSync(htmlReportPath) ? htmlReportPath : null
      });
    });
  });

module.exports = { runK6Script, detectK6, parseMetricLines, THRESHOLD_FAILURE_EXIT_CODE };
