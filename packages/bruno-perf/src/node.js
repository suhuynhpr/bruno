const fs = require('fs');
const path = require('path');
const { parseDataFileContent } = require('./dataFile');
const { readGitContext } = require('./gitContext');

// Guards against a stray multi-GB file being read into memory and then staged as a k6 data file.
// Large enough for realistic account/fixture pools, small enough to fail fast.
const MAX_DATA_FILE_BYTES = 50 * 1024 * 1024;

const SUPPORTED_EXTENSIONS = ['.csv', '.json'];

/**
 * Reads a CSV or JSON data file into `{ columns, rows }` — the pool a perf test draws a row from
 * per VU/iteration, so every virtual user sends different data instead of replaying one identical
 * request. Column names become `{{name}}` tokens usable anywhere in the request.
 *
 * This is the Node-only half of the package: everything reachable from the root entry point stays
 * browser-safe so the renderer can import it.
 */
/**
 * Where a configured data-file path actually points.
 *
 * A relative path resolves against the collection, not the process's working directory. The directory a
 * process happens to start in is not a property of the test: for the app it is wherever the desktop
 * launcher was invoked from, which no user chose and which differs between machines. Resolving against
 * the collection is what lets `./workflow-steps.csv` travel with the committed test and work on a
 * teammate's machine and in CI.
 *
 * An absolute path is honoured as given, so tests configured before this still load their file.
 */
const resolveDataFilePath = (dataFilePath, collectionPath) => {
  if (!dataFilePath || !dataFilePath.trim()) return null;

  const configured = dataFilePath.trim();
  if (path.isAbsolute(configured)) return configured;

  return path.resolve(collectionPath || process.cwd(), configured);
};

const readDataFile = (filePath) => {
  if (!filePath || !filePath.trim()) {
    throw new Error('No data file path provided.');
  }

  const resolvedPath = path.resolve(filePath);
  const extension = path.extname(resolvedPath).toLowerCase();

  if (!SUPPORTED_EXTENSIONS.includes(extension)) {
    throw new Error(`Data file must be .csv or .json — got "${extension || 'no extension'}".`);
  }
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Data file not found: ${resolvedPath}`);
  }

  const { size } = fs.statSync(resolvedPath);
  if (size > MAX_DATA_FILE_BYTES) {
    throw new Error(`Data file is too large (${Math.round(size / 1024 / 1024)} MB) — the limit is 50 MB.`);
  }

  return parseDataFileContent(fs.readFileSync(resolvedPath, 'utf8'), extension);
};

module.exports = { readDataFile, resolveDataFilePath, readGitContext, MAX_DATA_FILE_BYTES };
