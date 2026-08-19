const mockStoreData = new Map();

jest.mock('electron-store', () =>
  jest.fn().mockImplementation(() => ({
    get: (key, fallback) => (mockStoreData.has(key) ? mockStoreData.get(key) : fallback),
    set: (key, value) => mockStoreData.set(key, value),
    delete: (key) => mockStoreData.delete(key)
  }))
);

const perfRunsStore = require('./perf-runs');
const { MAX_RUNS_PER_ITEM, itemKey } = require('./perf-runs');

const PATH_A = '/collections/api/load.perf-flow.json';
const PATH_B = '/collections/api/other.perf-flow.json';

describe('perfRunsStore', () => {
  beforeEach(() => mockStoreData.clear());

  it('returns an empty history for an item that has never run', () => {
    expect(perfRunsStore.getRuns(PATH_A)).toEqual([]);
  });

  it('stores newest runs first so the latest result reads off the top', () => {
    perfRunsStore.addRun(PATH_A, { runUid: 'r1' });
    perfRunsStore.addRun(PATH_A, { runUid: 'r2' });

    expect(perfRunsStore.getRuns(PATH_A)).toEqual([{ runUid: 'r2' }, { runUid: 'r1' }]);
  });

  it('keeps each item history separate', () => {
    perfRunsStore.addRun(PATH_A, { runUid: 'a1' });
    perfRunsStore.addRun(PATH_B, { runUid: 'b1' });

    expect(perfRunsStore.getRuns(PATH_A)).toEqual([{ runUid: 'a1' }]);
    expect(perfRunsStore.getRuns(PATH_B)).toEqual([{ runUid: 'b1' }]);
  });

  it('drops the oldest run once the retention cap is reached', () => {
    for (let i = 0; i < MAX_RUNS_PER_ITEM + 5; i++) {
      perfRunsStore.addRun(PATH_A, { runUid: `r${i}` });
    }
    const runs = perfRunsStore.getRuns(PATH_A);

    expect(runs).toHaveLength(MAX_RUNS_PER_ITEM);
    expect(runs[0].runUid).toBe(`r${MAX_RUNS_PER_ITEM + 4}`);
    expect(runs.some((run) => run.runUid === 'r0')).toBe(false);
  });

  it('clears only the requested item history', () => {
    perfRunsStore.addRun(PATH_A, { runUid: 'a1' });
    perfRunsStore.addRun(PATH_B, { runUid: 'b1' });

    perfRunsStore.clearRuns(PATH_A);

    expect(perfRunsStore.getRuns(PATH_A)).toEqual([]);
    expect(perfRunsStore.getRuns(PATH_B)).toEqual([{ runUid: 'b1' }]);
  });

  it('hashes the path so dots in a filename cannot nest the store key', () => {
    expect(itemKey(PATH_A)).toMatch(/^[0-9a-f]{40}$/);
    expect(itemKey(PATH_A)).not.toBe(itemKey(PATH_B));
  });
});

describe('baseline', () => {
  beforeEach(() => mockStoreData.clear());

  it('holds no baseline until one is pinned', () => {
    expect(perfRunsStore.getBaseline(PATH_A)).toBeNull();
  });

  it('stores the pinned run and reads it back', () => {
    const run = { runUid: 'r1', summary: { p95Ms: 100 } };

    expect(perfRunsStore.setBaseline(PATH_A, run)).toEqual(run);
    expect(perfRunsStore.getBaseline(PATH_A)).toEqual(run);
  });

  it('unpins when passed nothing', () => {
    perfRunsStore.setBaseline(PATH_A, { runUid: 'r1' });

    expect(perfRunsStore.setBaseline(PATH_A, null)).toBeNull();
    expect(perfRunsStore.getBaseline(PATH_A)).toBeNull();
  });

  it('keeps each test\'s baseline separate', () => {
    perfRunsStore.setBaseline(PATH_A, { runUid: 'a1' });
    perfRunsStore.setBaseline(PATH_B, { runUid: 'b1' });

    expect(perfRunsStore.getBaseline(PATH_A)).toEqual({ runUid: 'a1' });
    expect(perfRunsStore.getBaseline(PATH_B)).toEqual({ runUid: 'b1' });
  });

  // Stored whole rather than as a reference into the capped history: a baseline named by uid would be
  // dropped once enough runs accumulated, and a baseline that expires cannot answer the question it
  // exists for — whether a drift has built up across many runs.
  it('survives the run it was pinned from being dropped from history', () => {
    const pinned = { runUid: 'r0', summary: { p95Ms: 100 } };
    perfRunsStore.addRun(PATH_A, pinned);
    perfRunsStore.setBaseline(PATH_A, pinned);

    for (let i = 1; i <= MAX_RUNS_PER_ITEM + 5; i++) {
      perfRunsStore.addRun(PATH_A, { runUid: `r${i}` });
    }

    expect(perfRunsStore.getRuns(PATH_A).some((run) => run.runUid === 'r0')).toBe(false);
    expect(perfRunsStore.getBaseline(PATH_A)).toEqual(pinned);
  });

  // The button says "Clear"; a baseline left behind would keep comparing every later run against a run
  // the table no longer lists.
  it('is cleared along with the history', () => {
    perfRunsStore.addRun(PATH_A, { runUid: 'r1' });
    perfRunsStore.setBaseline(PATH_A, { runUid: 'r1' });

    perfRunsStore.clearRuns(PATH_A);

    expect(perfRunsStore.getBaseline(PATH_A)).toBeNull();
  });
});
