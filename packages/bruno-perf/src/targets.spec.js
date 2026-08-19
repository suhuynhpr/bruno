const { targetHostsOf, hostOf } = require('./targets');

const url = (...segments) => ({ urlSegments: segments });
const literal = (text) => ({ literal: text });

describe('hostOf', () => {
  it('reads the host from a fully static URL', () => {
    expect(hostOf([literal('https://api.example.com/users')])).toBe('api.example.com');
  });

  it('keeps a non-default port, which distinguishes two services on one machine', () => {
    expect(hostOf([literal('http://localhost:8081/ping')])).toBe('localhost:8081');
  });

  // The host is complete before the runtime value begins, so it is known.
  it('reads the host when only the path carries a runtime value', () => {
    expect(hostOf([literal('https://api.example.com/users/'), { varName: 'userId' }])).toBe('api.example.com');
  });

  // Guessing a host from a partial URL would put a wrong one in the history record, and a wrong host is
  // worse than none: it is what decides whether two runs are treated as measuring the same system.
  it('reports nothing when the URL begins with a runtime value', () => {
    expect(hostOf([{ varName: 'base' }, literal('/users')])).toBeNull();
    expect(hostOf([{ dataColumn: 'host' }, literal('/users')])).toBeNull();
  });

  it('reports nothing for a URL that never became absolute', () => {
    expect(hostOf([literal('/users')])).toBeNull();
    expect(hostOf([])).toBeNull();
    expect(hostOf(undefined)).toBeNull();
  });
});

describe('targetHostsOf', () => {
  it('reports each host once, however many steps reached it', () => {
    expect(targetHostsOf([
      url(literal('https://api.example.com/users')),
      url(literal('https://api.example.com/orders')),
      url(literal('https://auth.example.com/token'))
    ])).toEqual(['api.example.com', 'auth.example.com']);
  });

  // Sorted so two runs that reached the same hosts in a different step order still compare as equal.
  it('sorts them, so the list compares as a set', () => {
    expect(targetHostsOf([url(literal('https://b.example.com/')), url(literal('https://a.example.com/'))]))
      .toEqual(['a.example.com', 'b.example.com']);
  });

  it('leaves out the steps whose host could not be determined', () => {
    expect(targetHostsOf([
      url(literal('https://api.example.com/users')),
      url({ varName: 'base' }, literal('/orders'))
    ])).toEqual(['api.example.com']);
  });

  it('is empty rather than absent for a run built entirely on captured values', () => {
    expect(targetHostsOf([url({ varName: 'base' })])).toEqual([]);
    expect(targetHostsOf([])).toEqual([]);
    expect(targetHostsOf(undefined)).toEqual([]);
  });
});
