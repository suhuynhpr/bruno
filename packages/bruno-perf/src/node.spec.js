const path = require('path');
const { resolveDataFilePath } = require('./node');

describe('resolveDataFilePath', () => {
  const COLLECTION = path.join(path.sep, 'home', 'me', 'collections', 'change-management');

  // The directory a process starts in is not a property of the test: for the app it is wherever the
  // desktop launcher was invoked from, which no user chose and which differs between machines.
  it('resolves a relative path against the collection, not the working directory', () => {
    expect(resolveDataFilePath('./workflow-steps.csv', COLLECTION))
      .toBe(path.join(COLLECTION, 'workflow-steps.csv'));
    expect(resolveDataFilePath('data/steps.csv', COLLECTION))
      .toBe(path.join(COLLECTION, 'data', 'steps.csv'));
  });

  it('resolves a path that climbs out of the collection', () => {
    expect(resolveDataFilePath('../shared/steps.csv', COLLECTION))
      .toBe(path.join(path.dirname(COLLECTION), 'shared', 'steps.csv'));
  });

  // Tests configured before relative paths were understood still load their file.
  it('honours an absolute path as given', () => {
    const absolute = path.join(path.sep, 'tmp', 'pool.csv');

    expect(resolveDataFilePath(absolute, COLLECTION)).toBe(absolute);
  });

  it('falls back to the working directory when no collection is known', () => {
    expect(resolveDataFilePath('steps.csv', null)).toBe(path.resolve(process.cwd(), 'steps.csv'));
  });

  it('reports no path rather than resolving the collection itself', () => {
    expect(resolveDataFilePath('', COLLECTION)).toBeNull();
    expect(resolveDataFilePath('   ', COLLECTION)).toBeNull();
    expect(resolveDataFilePath(null, COLLECTION)).toBeNull();
    expect(resolveDataFilePath(undefined, COLLECTION)).toBeNull();
  });

  it('ignores surrounding whitespace a typed path picks up', () => {
    expect(resolveDataFilePath('  ./steps.csv  ', COLLECTION)).toBe(path.join(COLLECTION, 'steps.csv'));
  });
});
