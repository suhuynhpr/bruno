const { buildTemplateSegments, isStaticSegments, joinStaticSegments } = require('./templateSegments');

describe('buildTemplateSegments', () => {
  it('returns a single literal segment for a string with no tokens', () => {
    expect(buildTemplateSegments('https://api.example.com/users')).toEqual([
      { literal: 'https://api.example.com/users' }
    ]);
  });

  it('resolves a static variable inline as a literal', () => {
    const segments = buildTemplateSegments('{{baseUrl}}/users', { baseUrl: 'https://api.example.com' });
    expect(segments).toEqual([{ literal: 'https://api.example.com' }, { literal: '/users' }]);
  });

  it('emits a variable segment for a declared extract-var reference', () => {
    const segments = buildTemplateSegments('{{baseUrl}}/users/{{userId}}', { baseUrl: 'https://api.example.com' }, new Set(['userId']));
    expect(segments).toEqual([
      { literal: 'https://api.example.com' },
      { literal: '/users/' },
      { varName: 'userId' }
    ]);
  });

  it('leaves an unresolvable token as literal text rather than throwing', () => {
    const segments = buildTemplateSegments('{{unknownVar}}/path');
    expect(segments).toEqual([{ literal: '{{unknownVar}}' }, { literal: '/path' }]);
  });

  it('handles a string that is entirely a variable reference', () => {
    const segments = buildTemplateSegments('{{token}}', {}, new Set(['token']));
    expect(segments).toEqual([{ varName: 'token' }]);
  });

  it('handles multiple extract-var references in one string', () => {
    const segments = buildTemplateSegments('{{a}}-{{b}}', {}, new Set(['a', 'b']));
    expect(segments).toEqual([{ varName: 'a' }, { literal: '-' }, { varName: 'b' }]);
  });

  it('returns an empty array for null or undefined input', () => {
    expect(buildTemplateSegments(null)).toEqual([]);
    expect(buildTemplateSegments(undefined)).toEqual([]);
  });
});

describe('isStaticSegments / joinStaticSegments', () => {
  it('identifies segments with no variable reference as static', () => {
    const segments = buildTemplateSegments('https://api.example.com/users');
    expect(isStaticSegments(segments)).toBe(true);
    expect(joinStaticSegments(segments)).toBe('https://api.example.com/users');
  });

  it('identifies segments containing a variable reference as non-static', () => {
    const segments = buildTemplateSegments('{{token}}', {}, new Set(['token']));
    expect(isStaticSegments(segments)).toBe(false);
  });
});
