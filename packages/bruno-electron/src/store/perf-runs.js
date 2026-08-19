const crypto = require('crypto');
const Store = require('electron-store');

// Enough to see a trend and spot a regression against recent history without the store growing
// without bound; the oldest run is dropped once the cap is reached.
const MAX_RUNS_PER_ITEM = 25;

/**
 * Run history is keyed by the test item's own file path, hashed. The path is what stays stable
 * across app restarts — an item's in-memory `uid` is regenerated every time a collection loads,
 * so history keyed on it would silently detach from its test. Hashing keeps electron-store's
 * dot-notation from splitting a path like `a.b/c.json` into nested keys.
 */
const itemKey = (pathname) => crypto.createHash('sha1').update(String(pathname)).digest('hex');

class PerfRunsStore {
  constructor() {
    this.store = new Store({ name: 'perf-runs', clearInvalidConfig: true });
  }

  getRuns(pathname) {
    return this.store.get(`runs.${itemKey(pathname)}`, []);
  }

  /** Appends a finished run, newest first, trimming the oldest beyond the retention cap. */
  addRun(pathname, run) {
    const key = `runs.${itemKey(pathname)}`;
    const runs = [run, ...this.store.get(key, [])].slice(0, MAX_RUNS_PER_ITEM);
    this.store.set(key, runs);
    return runs;
  }

  /**
   * The run every later run is measured against, stored whole rather than as a reference into the
   * history above.
   *
   * A reference would not survive: history is capped, so the run a baseline names is eventually dropped
   * — and a baseline that expires after 25 runs cannot answer the question it exists for, which is
   * whether a slow drift has accumulated across many runs.
   */
  getBaseline(pathname) {
    return this.store.get(`baseline.${itemKey(pathname)}`, null);
  }

  setBaseline(pathname, run) {
    const key = `baseline.${itemKey(pathname)}`;
    if (!run) {
      this.store.delete(key);
      return null;
    }
    this.store.set(key, run);
    return run;
  }

  /**
   * Clears the baseline along with the history. The button says "Clear", and a baseline left behind
   * would keep every later run compared against a run the table no longer lists.
   */
  clearRuns(pathname) {
    this.store.delete(`runs.${itemKey(pathname)}`);
    this.store.delete(`baseline.${itemKey(pathname)}`);
  }
}

module.exports = new PerfRunsStore();
module.exports.MAX_RUNS_PER_ITEM = MAX_RUNS_PER_ITEM;
module.exports.itemKey = itemKey;
