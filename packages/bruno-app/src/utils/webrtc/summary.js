/**
 * Each call contributes a 'connecting' entry followed by exactly one terminal entry
 * (connected/failed/timeout/cancelled). Summarizing only counts the terminal entries — a
 * 'connecting' entry with no terminal pair yet (test still running) isn't resolved either way.
 */
const TERMINAL_STATUSES = ['connected', 'failed', 'timeout', 'cancelled'];

export const computeWebRtcSummary = (callResults) => {
  const terminal = callResults.filter((r) => TERMINAL_STATUSES.includes(r.status));
  const connected = terminal.filter((r) => r.status === 'connected');
  const connectTimes = connected.map((r) => r.connectedAtMs).filter((v) => v !== null && v !== undefined);

  return {
    totalCalls: terminal.length,
    connectedCalls: connected.length,
    connectSuccessRate: terminal.length ? connected.length / terminal.length : 0,
    avgConnectMs: connectTimes.length ? connectTimes.reduce((sum, v) => sum + v, 0) / connectTimes.length : 0
  };
};

/** Running count of in-flight calls at each point in the result stream, for a "concurrent active calls" chart. */
export const computeConcurrentCallsSeries = (callResults) => {
  let active = 0;
  return callResults.map((result) => {
    active += result.status === 'connecting' ? 1 : -1;
    return Math.max(0, active);
  });
};
