import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RunHistory from './index';

jest.mock('./StyledWrapper', () => ({ children, ...props }) => <div {...props}>{children}</div>);
jest.mock('ui/Button/index', () => ({ children, icon, ...props }) => <button type="button" {...props}>{children}</button>);

const run = ({ uid, p95Ms, context }) => ({
  runUid: uid,
  startedAt: 1700000000000,
  verdict: 'passed',
  config: { loadModel: 'vus', vus: 10 },
  context,
  summary: { requestCount: 100, p95Ms, errorRate: 0 }
});

const staging = { environmentName: 'staging', targets: ['api.staging.example.com'], git: { commit: 'a1b2c3d', branch: 'main', dirty: false } };

const renderRuns = (runs, props = {}) =>
  render(<RunHistory runs={runs} onExport={() => {}} onClear={() => {}} onPin={() => {}} {...props} />);

describe('RunHistory context', () => {
  it('names the environment and commit each run was measured at', () => {
    renderRuns([run({ uid: 'r1', p95Ms: 100, context: staging })]);

    expect(screen.getByText('staging')).toBeInTheDocument();
    expect(screen.getByText('a1b2c3d')).toBeInTheDocument();
  });

  // A commit recorded against a modified tree does not describe what ran.
  it('marks a commit measured against uncommitted changes', () => {
    renderRuns([run({ uid: 'r1', p95Ms: 100, context: { ...staging, git: { ...staging.git, dirty: true } } })]);

    expect(screen.getByLabelText('with uncommitted changes')).toBeInTheDocument();
  });

  it('says so when a run has no environment selected, rather than leaving the cell blank', () => {
    renderRuns([run({ uid: 'r1', p95Ms: 100, context: { ...staging, environmentName: null } })]);

    expect(screen.getByText('no env')).toBeInTheDocument();
  });

  it('reports a change between two runs of the same system', () => {
    renderRuns([
      run({ uid: 'r2', p95Ms: 150, context: staging }),
      run({ uid: 'r1', p95Ms: 100, context: staging })
    ]);

    expect(screen.getByText(/50%/)).toBeInTheDocument();
  });

  // The delta between two environments describes the difference between two systems, so showing it as a
  // regression arrow is the misreading this column exists to prevent.
  it('shows no change between runs of different environments, and says why', () => {
    renderRuns([
      run({ uid: 'r2', p95Ms: 150, context: { ...staging, environmentName: 'prod' } }),
      run({ uid: 'r1', p95Ms: 100, context: staging })
    ]);

    expect(screen.queryByText(/50%/)).not.toBeInTheDocument();
    expect(screen.getByTitle(/different environment or reached different hosts/)).toBeInTheDocument();
  });

  // Runs recorded before provenance was kept still compare, or the table would lose its deltas entirely
  // on upgrade.
  it('still compares runs that predate the recorded context', () => {
    renderRuns([
      run({ uid: 'r2', p95Ms: 150, context: undefined }),
      run({ uid: 'r1', p95Ms: 100, context: undefined })
    ]);

    expect(screen.getByText(/50%/)).toBeInTheDocument();
    expect(screen.queryByTitle(/different environment/)).not.toBeInTheDocument();
  });
});

describe('RunHistory baseline', () => {
  // Eight runs, each 4% slower than the one before it — under the 5% floor every single time, and 32%
  // slower by the end. This is the shape a baseline exists for: comparing neighbours reports nothing at
  // all, run after run, while the service halves its headroom.
  const drift = Array.from({ length: 8 }, (unused, index) => {
    const stepsFromOldest = 7 - index;
    return run({ uid: `r${stepsFromOldest}`, p95Ms: 100 * 1.04 ** stepsFromOldest, context: staging });
  });
  const oldest = drift[drift.length - 1];

  it('shows no drift at all when each run is only compared with the one before it', () => {
    renderRuns(drift);

    expect(screen.queryByText(/▲/)).not.toBeInTheDocument();
  });

  it('surfaces the accumulated drift once a run is pinned', () => {
    renderRuns(drift, { baseline: oldest });

    // 1.04^7 — invisible seven times over, a third of the budget gone.
    expect(screen.getByTestId('perf-run-row-r7')).toHaveTextContent('32%');
    expect(screen.getByTestId('perf-run-row-r4')).toHaveTextContent('17%');
  });

  // The same "▲12%" means two different things depending on the reference, so the table has to say which
  // one is in force.
  it('says which reference the percentages describe', () => {
    renderRuns(drift, { baseline: oldest });

    expect(screen.getByTestId('perf-baseline-note')).toBeInTheDocument();
  });

  it('says nothing about a reference when none is pinned', () => {
    renderRuns(drift);

    expect(screen.queryByTestId('perf-baseline-note')).not.toBeInTheDocument();
  });

  it('marks the pinned run and leaves it without a comparison of its own', () => {
    renderRuns(drift, { baseline: oldest });

    const baselineRow = screen.getByTestId('perf-run-row-r0');
    expect(baselineRow).toHaveClass('is-baseline');
    expect(baselineRow).not.toHaveTextContent('▲');
  });

  it('pins the run whose control was used', async () => {
    const onPin = jest.fn();
    renderRuns(drift, { onPin });

    await userEvent.click(screen.getByTestId('perf-pin-run-r6'));

    expect(onPin).toHaveBeenCalledWith(drift[1]);
  });

  it('unpins when the pinned run\'s own control is used again', async () => {
    const onPin = jest.fn();
    renderRuns(drift, { baseline: drift[1], onPin });

    await userEvent.click(screen.getByTestId('perf-pin-run-r6'));

    expect(onPin).toHaveBeenCalledWith(null);
  });

  // A baseline recorded against another environment describes a different system, so the delta would not
  // be a regression — the same refusal that applies between neighbouring runs.
  it('refuses to compare against a baseline from a different environment', () => {
    renderRuns([run({ uid: 'r2', p95Ms: 150, context: staging })], {
      baseline: run({ uid: 'r1', p95Ms: 100, context: { ...staging, environmentName: 'prod' } })
    });

    expect(screen.queryByText(/50%/)).not.toBeInTheDocument();
    expect(screen.getByTitle(/different environment or reached different hosts/)).toBeInTheDocument();
  });
});
