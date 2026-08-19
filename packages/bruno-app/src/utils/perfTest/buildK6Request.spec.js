jest.mock('utils/collections/index', () => {
  const actual = jest.requireActual('utils/collections/index');

  return {
    ...actual,
    getAllVariables: jest.fn(() => ({
      baseUrl: 'https://api.example.com',
      token: 'secret-token-123'
    })),
    getTreePathFromCollectionToItem: jest.fn(() => [])
  };
});

import { buildK6Request } from './buildK6Request';

const baseCollection = { uid: 'collection-1', root: { request: { auth: { mode: 'none' } } } };

// The builder emits template segments so a data-file column can resolve per iteration; these
// flatten a fully-static result back to the plain string the assertion cares about.
const joinSegments = (segments) => segments.map((s) => s.literal).join('');
const headerValues = (headerSegments) =>
  headerSegments.map((h) => ({ name: h.name, value: joinSegments(h.segments) }));

describe('buildK6Request', () => {
  it('interpolates collection/runtime variables in the url', async () => {
    const item = {
      request: {
        method: 'GET',
        url: '{{baseUrl}}/users',
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'none' }
      }
    };

    const result = await buildK6Request({ item, collection: baseCollection });

    expect(joinSegments(result.urlSegments)).toBe('https://api.example.com/users');
  });

  it('interpolates variables inside headers', async () => {
    const item = {
      request: {
        method: 'GET',
        url: '{{baseUrl}}/users',
        headers: [{ name: 'X-Token', value: '{{token}}', enabled: true }],
        auth: { mode: 'none' },
        body: { mode: 'none' }
      }
    };

    const result = await buildK6Request({ item, collection: baseCollection });

    expect(headerValues(result.headerSegments)).toContainEqual({ name: 'X-Token', value: 'secret-token-123' });
  });

  it('resolves bearer auth into an Authorization header', async () => {
    const item = {
      request: {
        method: 'GET',
        url: '{{baseUrl}}/users',
        headers: [],
        auth: { mode: 'bearer', bearer: { token: '{{token}}' } },
        body: { mode: 'none' }
      }
    };

    const result = await buildK6Request({ item, collection: baseCollection });

    expect(headerValues(result.headerSegments)).toContainEqual({ name: 'Authorization', value: 'Bearer secret-token-123' });
  });

  it('resolves basic auth into an Authorization header', async () => {
    const item = {
      request: {
        method: 'GET',
        url: '{{baseUrl}}/users',
        headers: [],
        auth: { mode: 'basic', basic: { username: 'admin', password: 'pass' } },
        body: { mode: 'none' }
      }
    };

    const result = await buildK6Request({ item, collection: baseCollection });

    const authHeader = headerValues(result.headerSegments).find((h) => h.name === 'Authorization');
    expect(authHeader.value).toBe(`Basic ${Buffer.from('admin:pass').toString('base64')}`);
  });

  it('produces an interpolated JSON body', async () => {
    const item = {
      request: {
        method: 'POST',
        url: '{{baseUrl}}/users',
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'json', json: '{"token":"{{token}}"}' }
      }
    };

    const result = await buildK6Request({ item, collection: baseCollection });

    expect(JSON.parse(joinSegments(result.bodyTextSegments))).toEqual({ token: 'secret-token-123' });
  });

  it('rejects request-signing auth modes with a clear error', async () => {
    const item = {
      request: {
        method: 'GET',
        url: '{{baseUrl}}/users',
        headers: [],
        auth: { mode: 'digest', digest: { username: 'admin', password: 'pass' } },
        body: { mode: 'none' }
      }
    };

    await expect(buildK6Request({ item, collection: baseCollection })).rejects.toThrow(/digest/);
  });

  it('rejects unsupported body modes with a clear error', async () => {
    const item = {
      request: {
        method: 'POST',
        url: '{{baseUrl}}/users',
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'multipartForm', multipartForm: [] }
      }
    };

    await expect(buildK6Request({ item, collection: baseCollection })).rejects.toThrow(/multipartForm/);
  });

  it('resolves inherited auth from the collection root', async () => {
    const item = {
      request: {
        method: 'GET',
        url: '{{baseUrl}}/users',
        headers: [],
        auth: { mode: 'inherit' },
        body: { mode: 'none' }
      }
    };
    const collection = { uid: 'collection-1', root: { request: { auth: { mode: 'bearer', bearer: { token: '{{token}}' } } } } };

    const result = await buildK6Request({ item, collection });

    expect(headerValues(result.headerSegments)).toContainEqual({ name: 'Authorization', value: 'Bearer secret-token-123' });
  });

  it('defers a data-file column to a runtime row lookup instead of resolving it', async () => {
    const item = {
      request: {
        method: 'POST',
        url: '{{baseUrl}}/users/{{userId}}',
        headers: [{ name: 'X-User', value: '{{username}}', enabled: true }],
        auth: { mode: 'none' },
        body: { mode: 'json', json: '{"pw":"{{password}}"}' }
      }
    };

    const result = await buildK6Request({
      item,
      collection: baseCollection,
      dataColumns: ['userId', 'username', 'password']
    });

    expect(result.urlSegments).toEqual([{ literal: 'https://api.example.com/users/' }, { dataColumn: 'userId' }]);
    expect(result.headerSegments).toContainEqual({ name: 'X-User', segments: [{ dataColumn: 'username' }] });
    expect(result.bodyTextSegments).toEqual([
      { literal: expect.stringContaining('"pw"') },
      { dataColumn: 'password' },
      { literal: expect.stringContaining('}') }
    ]);
  });

  it('still resolves environment variables that are not data-file columns', async () => {
    const item = {
      request: {
        method: 'GET',
        url: '{{baseUrl}}/users/{{userId}}',
        headers: [],
        auth: { mode: 'none' },
        body: { mode: 'none' }
      }
    };

    const result = await buildK6Request({ item, collection: baseCollection, dataColumns: ['userId'] });

    expect(result.urlSegments).toEqual([{ literal: 'https://api.example.com/users/' }, { dataColumn: 'userId' }]);
  });
});
