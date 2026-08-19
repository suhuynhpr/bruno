const { execFile } = require('child_process');
const path = require('path');

/**
 * The commit a run was measured at, read from the collection's own repository.
 *
 * A history table full of timestamps cannot answer "what changed between these two runs". The commit
 * can, and collections live in git already — this is the one piece of provenance that costs nothing to
 * capture and cannot be reconstructed later.
 *
 * Plain `git` rather than bruno-electron's simple-git helpers: `bru perf` records the same field in CI
 * and cannot take on that dependency for one read, and a commit derived two different ways in the two
 * hosts would make their histories incomparable. Read-only, and absent rather than fatal when there is
 * no repository or no git on PATH — provenance is worth having, never worth failing a run over.
 */

// A hung git call must not delay the run's history record. Reading a commit is a local operation; if it
// has not answered by now something is wrong with the repository, not with our patience.
const GIT_TIMEOUT_MS = 3000;

// What `git rev-parse --short` gives by default. Sliced here instead because the whole context comes
// from one command below, and two commands could disagree with each other.
const SHORT_COMMIT_LENGTH = 7;

const OID_LINE = '# branch.oid ';
const HEAD_LINE = '# branch.head ';

/**
 * `git status --porcelain=v2 --branch` reports the commit, the branch and every modified file in one
 * answer. One call rather than a `rev-parse` plus a `status`: it is cheaper, and more importantly the
 * three facts are then guaranteed to describe the same moment — a commit read before a status can
 * describe a tree that changed in between.
 */
const readStatus = (cwd) =>
  new Promise((resolve) => {
    execFile(
      'git',
      ['status', '--porcelain=v2', '--branch'],
      { cwd, timeout: GIT_TIMEOUT_MS, windowsHide: true },
      (error, stdout) => resolve(error ? null : stdout)
    );
  });

/**
 * `{ commit, branch, dirty }`, or null when the directory is not in a repository.
 *
 * `dirty` is not decoration: a commit recorded against a modified working tree does not describe what
 * ran, and unmarked it is worse than no commit at all — it points a later reader at code that was never
 * measured.
 */
const readGitContext = async (fileOrDirPath) => {
  if (!fileOrDirPath) return null;

  // Callers hold the test's own file path; git needs a directory, and the repository is found by git
  // itself walking up from there.
  const cwd = path.extname(fileOrDirPath) ? path.dirname(fileOrDirPath) : fileOrDirPath;

  const status = await readStatus(cwd);
  if (status === null) return null;

  const lines = status.split('\n');
  const oid = lines.find((line) => line.startsWith(OID_LINE))?.slice(OID_LINE.length).trim();
  const head = lines.find((line) => line.startsWith(HEAD_LINE))?.slice(HEAD_LINE.length).trim();

  // A repository with no commit yet reports the oid as "(initial)"; there is nothing to record.
  if (!oid || oid.startsWith('(')) return null;

  return {
    commit: oid.slice(0, SHORT_COMMIT_LENGTH),
    // Detached HEAD reports "(detached)", which names nothing.
    branch: head && !head.startsWith('(') ? head : null,
    dirty: lines.some((line) => line.length > 0 && !line.startsWith('#'))
  };
};

module.exports = { readGitContext };
