jest.mock('utils/collections/index', () => {
  const actual = jest.requireActual('utils/collections/index');

  return {
    ...actual,
    getAllVariables: jest.fn(() => ({ baseUrl: 'https://api.example.com' })),
    getTreePathFromCollectionToItem: jest.fn(() => []),
    findItemInCollection: jest.fn(),
    findItemInCollectionByPathname: jest.fn()
  };
});

import { findItemInCollection, findItemInCollectionByPathname } from 'utils/collections/index';
import { buildK6FlowRequest } from './buildK6FlowRequest';

const baseCollection = { uid: 'collection-1', root: { request: { auth: { mode: 'none' } } } };

const loginItem = {
  uid: 'item-login',
  name: 'Login',
  type: 'http-request',
  request: {
    method: 'POST',
    url: '{{baseUrl}}/login',
    headers: [],
    auth: { mode: 'none' },
    body: { mode: 'json', json: '{"user":"admin"}' }
  }
};

const getOrdersItem = {
  uid: 'item-orders',
  name: 'Get Orders',
  type: 'http-request',
  request: {
    method: 'GET',
    url: '{{baseUrl}}/users/{{userId}}/orders',
    headers: [{ name: 'Authorization', value: 'Bearer {{authToken}}', enabled: true }],
    auth: { mode: 'none' },
    body: { mode: 'none' }
  }
};

const signalItem = {
  uid: 'item-signal',
  name: 'Signal',
  type: 'ws-request',
  request: {
    url: 'wss://api.example.com/signal',
    headers: [],
    auth: { mode: 'bearer', bearer: { token: '{{authToken}}' } },
    body: { mode: 'ws', ws: [{ name: 'offer', type: 'text', content: '{"sdp":"{{sdpOffer}}"}' }] }
  }
};

beforeEach(() => {
  findItemInCollection.mockImplementation((collection, uid) => {
    if (uid === 'item-login') return loginItem;
    if (uid === 'item-orders') return getOrdersItem;
    if (uid === 'item-signal') return signalItem;
    return null;
  });
  findItemInCollectionByPathname.mockImplementation((collection, pathname) =>
    pathname === '/c/login.yml' ? loginItem : null
  );
});

describe('buildK6FlowRequest', () => {
  it('resolves a single-step flow the same way a standalone request would', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Login only',
      weightPercent: 100,
      steps: [{ itemUid: 'item-login', extractVars: [] }]
    };

    const result = await buildK6FlowRequest({ flow, collection: baseCollection });

    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].urlSegments).toEqual([{ literal: 'https://api.example.com/login' }]);
  });

  it('emits variable segments for a later step referencing an earlier step extract var', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Login then fetch orders',
      weightPercent: 100,
      steps: [
        { itemUid: 'item-login', extractVars: [{ name: 'authToken', path: 'body.token' }, { name: 'userId', path: 'body.id' }] },
        { itemUid: 'item-orders', extractVars: [] }
      ]
    };

    const result = await buildK6FlowRequest({ flow, collection: baseCollection });

    expect(result.steps).toHaveLength(2);
    const [, ordersStep] = result.steps;
    expect(ordersStep.urlSegments).toEqual([
      { literal: 'https://api.example.com/users/' },
      { varName: 'userId' },
      { literal: '/orders' }
    ]);
    expect(ordersStep.headerSegments).toEqual([
      { name: 'Authorization', segments: [{ literal: 'Bearer ' }, { varName: 'authToken' }] }
    ]);
  });

  it('carries each step\'s declared extractVars through to the resolved step', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Login only',
      weightPercent: 100,
      steps: [{ itemUid: 'item-login', extractVars: [{ name: 'authToken', path: 'body.token' }] }]
    };

    const result = await buildK6FlowRequest({ flow, collection: baseCollection });

    expect(result.steps[0].extractVars).toEqual([{ name: 'authToken', path: 'body.token' }]);
  });

  it('falls back to the pathname when the recorded uid is from an earlier collection load', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Flow read back from disk',
      weightPercent: 100,
      steps: [{ itemUid: 'uid-from-a-previous-session', itemPathname: '/c/login.yml', extractVars: [] }]
    };

    const result = await buildK6FlowRequest({ flow, collection: baseCollection });

    expect(result.steps[0].urlSegments).toEqual([{ literal: 'https://api.example.com/login' }]);
  });

  it('prefers the uid over the pathname, so an in-session move does not break the step', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Moved request',
      weightPercent: 100,
      steps: [{ itemUid: 'item-login', itemPathname: '/c/stale/old-location.yml', extractVars: [] }]
    };

    const result = await buildK6FlowRequest({ flow, collection: baseCollection });

    expect(result.steps[0].urlSegments).toEqual([{ literal: 'https://api.example.com/login' }]);
    expect(findItemInCollectionByPathname).not.toHaveBeenCalled();
  });

  it('throws a clear error when a step references a deleted request', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Broken flow',
      weightPercent: 100,
      steps: [{ itemUid: 'does-not-exist', extractVars: [] }]
    };

    await expect(buildK6FlowRequest({ flow, collection: baseCollection })).rejects.toThrow(/couldn't find a request/);
  });

  it('rejects a step whose request has a custom post-response script', async () => {
    findItemInCollection.mockImplementation((collection, uid) =>
      uid === 'item-login' ? { ...loginItem, request: { ...loginItem.request, script: { res: 'bru.setVar("x", 1);' } } } : null
    );

    const flow = {
      uid: 'flow-1',
      name: 'Scripted flow',
      weightPercent: 100,
      steps: [{ itemUid: 'item-login', extractVars: [] }]
    };

    await expect(buildK6FlowRequest({ flow, collection: baseCollection })).rejects.toThrow(/custom post-response script/);
  });

  it('propagates the unsupported-auth-mode rejection from a single step', async () => {
    findItemInCollection.mockImplementation((collection, uid) =>
      uid === 'item-login'
        ? { ...loginItem, request: { ...loginItem.request, auth: { mode: 'digest', digest: { username: 'a', password: 'b' } } } }
        : null
    );

    const flow = {
      uid: 'flow-1',
      name: 'Digest flow',
      weightPercent: 100,
      steps: [{ itemUid: 'item-login', extractVars: [] }]
    };

    await expect(buildK6FlowRequest({ flow, collection: baseCollection })).rejects.toThrow(/digest/);
  });

  it('resolves a WebSocket step, including its bearer auth header and message content', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Signal only',
      weightPercent: 100,
      steps: [{ itemUid: 'item-signal', extractVars: [] }]
    };

    const result = await buildK6FlowRequest({ flow, collection: baseCollection });

    expect(result.steps[0].kind).toBe('ws');
    expect(result.steps[0].urlSegments).toEqual([{ literal: 'wss://api.example.com/signal' }]);
    // `{{authToken}}` resolves to no known variable here (no earlier step extracted it), so it
    // survives as literal text — same "leave unresolved tokens verbatim" behavior as buildTemplateSegments.
    expect(result.steps[0].headerSegments).toEqual([
      { name: 'Authorization', segments: [{ literal: 'Bearer ' }, { literal: '{{authToken}}' }] }
    ]);
  });

  it('chains an extract var from an earlier http step into a later WS step\'s message', async () => {
    const flow = {
      uid: 'flow-1',
      name: 'Login then signal',
      weightPercent: 100,
      steps: [
        { itemUid: 'item-login', extractVars: [{ name: 'sdpOffer', path: 'body.sdp' }] },
        { itemUid: 'item-signal', extractVars: [] }
      ]
    };

    const result = await buildK6FlowRequest({ flow, collection: baseCollection });

    expect(result.steps[1].messageSegments[0]).toEqual([
      { literal: '{"sdp":"' },
      { varName: 'sdpOffer' },
      { literal: '"}' }
    ]);
  });

  it('rejects a WS step using a request-signing auth mode', async () => {
    findItemInCollection.mockImplementation((collection, uid) =>
      uid === 'item-signal'
        ? { ...signalItem, request: { ...signalItem.request, auth: { mode: 'oauth2', oauth2: {} } } }
        : null
    );

    const flow = {
      uid: 'flow-1',
      name: 'OAuth2 signal',
      weightPercent: 100,
      steps: [{ itemUid: 'item-signal', extractVars: [] }]
    };

    await expect(buildK6FlowRequest({ flow, collection: baseCollection })).rejects.toThrow(/oauth2/);
  });

  it('rejects an unsupported request type such as graphql-request', async () => {
    findItemInCollection.mockImplementation((collection, uid) =>
      uid === 'item-graphql' ? { uid: 'item-graphql', name: 'GQL', type: 'graphql-request', request: {} } : null
    );

    const flow = {
      uid: 'flow-1',
      name: 'GraphQL flow',
      weightPercent: 100,
      steps: [{ itemUid: 'item-graphql', extractVars: [] }]
    };

    await expect(buildK6FlowRequest({ flow, collection: baseCollection })).rejects.toThrow(/graphql-request/);
  });
});
