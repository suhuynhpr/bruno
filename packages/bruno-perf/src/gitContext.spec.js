jest.mock('child_process', () => ({ execFile: jest.fn() }));

const { execFile } = require('child_process');
const { readGitContext } = require('./gitContext');

const respondWith = (stdout, error = null) => {
  execFile.mockImplementation((command, args, options, callback) => callback(error, stdout, ''));
};

const statusOf = ({ oid = 'cb03a91ed0b793ed8a2beef444fb6d2f652f2441', head = 'main', changed = [] }) =>
  [`# branch.oid ${oid}`, `# branch.head ${head}`, '# branch.ab +0 -0', ...changed].join('\n');

describe('readGitContext', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reads the commit, branch and clean tree in a single git call', async () => {
    respondWith(statusOf({}));

    await expect(readGitContext('/collections/api')).resolves.toEqual({
      commit: 'cb03a91',
      branch: 'main',
      dirty: false
    });
    // One call, so the three facts cannot describe two different moments.
    expect(execFile).toHaveBeenCalledTimes(1);
  });

  // A commit recorded against a modified working tree does not describe what ran, and unmarked it points
  // a later reader at code that was never measured.
  it('marks a working tree with uncommitted changes', async () => {
    respondWith(statusOf({ changed: ['1 .M N... 100644 100644 100644 abc abc request.bru'] }));

    await expect(readGitContext('/collections/api')).resolves.toMatchObject({ dirty: true });
  });

  it('shortens the commit the way git itself would', async () => {
    respondWith(statusOf({ oid: 'abcdef1234567890abcdef1234567890abcdef12' }));

    await expect(readGitContext('/collections/api')).resolves.toMatchObject({ commit: 'abcdef1' });
  });

  // "(detached)" names nothing, so it is reported as no branch rather than as a branch called that.
  it('reports no branch on a detached HEAD', async () => {
    respondWith(statusOf({ head: '(detached)' }));

    await expect(readGitContext('/collections/api')).resolves.toMatchObject({ commit: 'cb03a91', branch: null });
  });

  // Provenance is worth having, never worth failing a run over.
  it('reports nothing outside a repository', async () => {
    respondWith('', new Error('not a git repository'));

    await expect(readGitContext('/tmp/loose')).resolves.toBeNull();
  });

  it('reports nothing in a repository with no commit yet', async () => {
    respondWith(['# branch.oid (initial)', '# branch.head main'].join('\n'));

    await expect(readGitContext('/collections/fresh')).resolves.toBeNull();
  });

  it('reports nothing when there is no path to read', async () => {
    await expect(readGitContext(null)).resolves.toBeNull();
    expect(execFile).not.toHaveBeenCalled();
  });

  // Callers hold the test's own file path, and git needs a directory.
  it('asks git from the directory holding the given file', async () => {
    respondWith(statusOf({}));

    await readGitContext('/collections/api/load.perf-flow.json');

    expect(execFile).toHaveBeenCalledWith(
      'git',
      expect.arrayContaining(['status', '--porcelain=v2', '--branch']),
      expect.objectContaining({ cwd: '/collections/api' }),
      expect.any(Function)
    );
  });

  // A hung git call must not hold up the run's history record.
  it('gives git a deadline', async () => {
    respondWith(statusOf({}));

    await readGitContext('/collections/api');

    expect(execFile.mock.calls[0][2].timeout).toBeGreaterThan(0);
  });
});
