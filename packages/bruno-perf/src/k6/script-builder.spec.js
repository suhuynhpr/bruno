const { buildK6Script } = require('./script-builder');

const literal = (text) => [{ literal: text }];

describe('buildK6Script', () => {
  it('embeds method, url and headers into the generated script', () => {
    const script = buildK6Script({
      request: {
        method: 'GET',
        urlSegments: literal('https://api.example.com/users'),
        headerSegments: [{ name: 'Authorization', segments: literal('Bearer token') }]
      },
      config: { vus: 5, durationSeconds: 10, rampUpSeconds: 0 }
    });

    expect(script).toContain('http.request("GET", "https://api.example.com/users", null, { headers: { "Authorization": "Bearer token" }, tags: { name: "request" } })');
  });

  it('embeds the resolved body text for methods that support one', () => {
    const script = buildK6Script({
      request: {
        method: 'POST',
        urlSegments: literal('https://api.example.com/users'),
        headerSegments: [],
        bodyTextSegments: literal('{"name":"bruno"}')
      },
      config: {}
    });

    expect(script).toContain(`http.request("POST", "https://api.example.com/users", ${JSON.stringify('{"name":"bruno"}')}, { headers: {  }, tags: { name: "request" } })`);
  });

  it('omits the body for GET requests even if bodyText is set', () => {
    const script = buildK6Script({
      request: {
        method: 'GET',
        urlSegments: literal('https://api.example.com'),
        headerSegments: [],
        bodyTextSegments: literal('{"ignored":true}')
      },
      config: {}
    });

    expect(script).not.toContain('ignored');
    expect(script).toContain('http.request("GET", "https://api.example.com", null,');
  });

  it('omits the body when bodyText is null', () => {
    const script = buildK6Script({
      request: { method: 'POST', urlSegments: literal('https://api.example.com'), headerSegments: [], bodyTextSegments: null },
      config: {}
    });

    expect(script).toContain('http.request("POST", "https://api.example.com", null, { headers: {  }, tags: { name: "request" } })');
  });

  it('produces a single sustain stage when no ramp-up is configured', () => {
    const script = buildK6Script({
      request: { method: 'GET', urlSegments: literal('https://api.example.com'), headerSegments: [] },
      config: { vus: 20, durationSeconds: 60, rampUpSeconds: 0 }
    });

    expect(script).toContain('"stages":[{"duration":"60s","target":20}]');
  });

  it('produces ramp-up, sustain, and ramp-down stages when configured', () => {
    const script = buildK6Script({
      request: { method: 'GET', urlSegments: literal('https://api.example.com'), headerSegments: [] },
      config: { vus: 10, durationSeconds: 60, rampUpSeconds: 10 }
    });

    expect(script).toContain(
      '"stages":[{"duration":"10s","target":10},{"duration":"40s","target":10},{"duration":"10s","target":0}]'
    );
  });

  it('clamps ramp-up so total stage time never exceeds the configured duration', () => {
    const script = buildK6Script({
      request: { method: 'GET', urlSegments: literal('https://api.example.com'), headerSegments: [] },
      config: { vus: 10, durationSeconds: 10, rampUpSeconds: 10 }
    });

    expect(script).toContain('"stages":[{"duration":"4s","target":10},{"duration":"2s","target":10},{"duration":"4s","target":0}]');
  });

  it('applies the configured p95 and error-rate thresholds', () => {
    const script = buildK6Script({
      request: { method: 'GET', urlSegments: literal('https://api.example.com'), headerSegments: [] },
      config: { thresholds: { p95Ms: 300, maxErrorRate: 0.05 } }
    });

    expect(script).toContain('[\'p(95)<300\']');
    expect(script).toContain('[\'rate<0.05\']');
  });

  describe('data file', () => {
    const dataRequest = {
      method: 'POST',
      urlSegments: [{ literal: 'https://api.example.com/login/' }, { dataColumn: 'username' }],
      headerSegments: [{ name: 'X-User', segments: [{ dataColumn: 'username' }] }],
      bodyTextSegments: [{ literal: '{"pw":"' }, { dataColumn: 'password' }, { literal: '"}' }]
    };

    it('loads the row pool through SharedArray and resolves columns off the drawn row', () => {
      const script = buildK6Script({
        request: dataRequest,
        config: {},
        dataSource: { jsonPath: '/tmp/rows.json', mode: 'sequential' }
      });

      expect(script).toContain('import { SharedArray } from \'k6/data\';');
      expect(script).toContain('return JSON.parse(open("/tmp/rows.json"));');
      expect(script).toContain('const __row = DATA[(__VU - 1 + __ITER) % DATA.length];');
      expect(script).toContain('"https://api.example.com/login/" + __row["username"]');
      expect(script).toContain('"X-User": __row["username"]');
      expect(script).toContain('"{\\"pw\\":\\"" + __row["password"] + "\\"}"');
    });

    it('gives each VU one fixed row in unique-per-vu mode', () => {
      const script = buildK6Script({
        request: dataRequest,
        config: {},
        dataSource: { jsonPath: '/tmp/rows.json', mode: 'unique-per-vu' }
      });

      expect(script).toContain('const __row = DATA[(__VU - 1) % DATA.length];');
    });

    it('draws an independent row per iteration in random mode', () => {
      const script = buildK6Script({
        request: dataRequest,
        config: {},
        dataSource: { jsonPath: '/tmp/rows.json', mode: 'random' }
      });

      expect(script).toContain('const __row = DATA[Math.floor(Math.random() * DATA.length)];');
    });

    it('names the orphaned column instead of emitting a dangling row reference', () => {
      expect(() => buildK6Script({ request: dataRequest, config: {} })).toThrow(
        /\{\{username\}\}.*no data file is loaded/
      );
    });

    it('emits no data-file machinery when nothing references a column', () => {
      const script = buildK6Script({
        request: { method: 'GET', urlSegments: literal('https://api.example.com'), headerSegments: [] },
        config: {}
      });

      expect(script).not.toContain('SharedArray');
      expect(script).not.toContain('__row');
    });
  });

  it('falls back to default thresholds when none are configured', () => {
    const script = buildK6Script({
      request: { method: 'GET', urlSegments: literal('https://api.example.com'), headerSegments: [] },
      config: {}
    });

    expect(script).toContain('[\'p(95)<500\']');
    expect(script).toContain('[\'rate<0.01\']');
  });
});
