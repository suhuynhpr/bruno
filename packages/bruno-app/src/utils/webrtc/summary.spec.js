import { computeWebRtcSummary, computeConcurrentCallsSeries } from './summary';

describe('computeWebRtcSummary', () => {
  it('returns zeroed values with no results', () => {
    expect(computeWebRtcSummary([])).toEqual({
      totalCalls: 0,
      connectedCalls: 0,
      connectSuccessRate: 0,
      avgConnectMs: 0
    });
  });

  it('ignores in-flight "connecting" entries', () => {
    const summary = computeWebRtcSummary([
      { callId: 'call-0', status: 'connecting' },
      { callId: 'call-0', status: 'connected', connectedAtMs: 500 }
    ]);
    expect(summary.totalCalls).toBe(1);
  });

  it('computes connect success rate from terminal statuses', () => {
    const summary = computeWebRtcSummary([
      { callId: 'call-0', status: 'connected', connectedAtMs: 500 },
      { callId: 'call-1', status: 'failed', connectedAtMs: null },
      { callId: 'call-2', status: 'timeout', connectedAtMs: null }
    ]);
    expect(summary.totalCalls).toBe(3);
    expect(summary.connectedCalls).toBe(1);
    expect(summary.connectSuccessRate).toBeCloseTo(1 / 3);
  });

  it('averages connect time across connected calls only', () => {
    const summary = computeWebRtcSummary([
      { callId: 'call-0', status: 'connected', connectedAtMs: 400 },
      { callId: 'call-1', status: 'connected', connectedAtMs: 600 },
      { callId: 'call-2', status: 'failed', connectedAtMs: null }
    ]);
    expect(summary.avgConnectMs).toBe(500);
  });
});

describe('computeConcurrentCallsSeries', () => {
  it('increments on connecting and decrements on a terminal status', () => {
    const series = computeConcurrentCallsSeries([
      { callId: 'call-0', status: 'connecting' },
      { callId: 'call-1', status: 'connecting' },
      { callId: 'call-0', status: 'connected' },
      { callId: 'call-1', status: 'failed' }
    ]);
    expect(series).toEqual([1, 2, 1, 0]);
  });

  it('never dips below zero', () => {
    const series = computeConcurrentCallsSeries([{ callId: 'call-0', status: 'failed' }]);
    expect(series).toEqual([0]);
  });
});
