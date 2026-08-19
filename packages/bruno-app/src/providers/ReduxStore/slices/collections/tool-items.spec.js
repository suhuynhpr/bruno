import reducer, { collectionAddFileEvent, collectionChangeFileEvent } from 'providers/ReduxStore/slices/collections';

const COLLECTION_UID = 'col-1';

const FLOWS = [{ uid: 'flow-1', name: 'Lịch triển khai', weightPercent: 100, steps: [{ itemName: 'summary' }] }];
const CONFIG = { vus: 20, durationSeconds: 60, thresholds: { p95Ms: 1500, maxErrorRate: 0.01 } };

const makeState = (items = []) => ({
  collections: [{ uid: COLLECTION_UID, pathname: '/coll', items }],
  tempDirectories: {}
});

const perfFlowFile = (overrides = {}) => ({
  meta: { collectionUid: COLLECTION_UID, pathname: '/coll/read-apis.perf-flow.json', name: 'read-apis.perf-flow.json' },
  data: {
    uid: 'tool-1',
    name: 'read-apis',
    type: 'perf-test-flow',
    flows: FLOWS,
    config: CONFIG,
    ...overrides
  }
});

const findItem = (state) => state.collections[0].items[0];

describe('tool items on file events', () => {
  it('carries a perf flow file’s flows and config onto the new item', () => {
    const state = reducer(makeState(), collectionAddFileEvent({ file: perfFlowFile() }));

    expect(findItem(state)).toEqual(expect.objectContaining({ type: 'perf-test-flow', flows: FLOWS, config: CONFIG }));
  });

  it('carries a webrtc call test’s callScript onto the new item', () => {
    const file = {
      meta: { collectionUid: COLLECTION_UID, pathname: '/coll/rest1.webrtc-call.json', name: 'rest1.webrtc-call.json' },
      data: {
        uid: 'tool-2',
        name: 'rest1',
        type: 'webrtc-call-test',
        config: { targetConcurrency: 5 },
        callScript: { mode: 'inline', code: 'module.exports = async () => ({ connected: true });', filePath: '' }
      }
    };

    const state = reducer(makeState(), collectionAddFileEvent({ file }));

    expect(findItem(state).callScript.mode).toBe('inline');
    expect(findItem(state).config).toEqual({ targetConcurrency: 5 });
  });

  it('updates flows in place when the file changes on disk', () => {
    const opened = reducer(makeState(), collectionAddFileEvent({ file: perfFlowFile() }));
    const editedFlows = [{ uid: 'flow-1', name: 'Report dashboard', weightPercent: 100, steps: [] }];

    const state = reducer(opened, collectionChangeFileEvent({ file: perfFlowFile({ flows: editedFlows }) }));

    expect(findItem(state).flows).toEqual(editedFlows);
  });

  it('leaves a request item untouched — it carries no tool content', () => {
    const file = {
      meta: { collectionUid: COLLECTION_UID, pathname: '/coll/login.yml', name: 'login.yml' },
      data: { uid: 'req-1', name: 'Login', type: 'http-request', request: { method: 'POST', url: '/login' } }
    };

    const item = findItem(reducer(makeState(), collectionAddFileEvent({ file })));

    expect(item.flows).toBeUndefined();
    expect(item.callScript).toBeUndefined();
    expect(item.request.url).toBe('/login');
  });
});
