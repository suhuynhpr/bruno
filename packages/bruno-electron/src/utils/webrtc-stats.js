/**
 * Registers every RTCPeerConnection the page creates on a global array, so their stats can be
 * read after the call script finishes.
 *
 * Bruno doesn't own the peer connection — the user's call script creates it, and Bruno has no
 * handle on it. Patching the constructor at document start is what makes media quality
 * observable without requiring the script to cooperate or return anything extra.
 */
const PEER_CONNECTION_PROBE = `
(function () {
  const Native = window.RTCPeerConnection;
  if (!Native) return;
  window.__brunoPeerConnections = [];
  function Patched(...args) {
    const pc = new Native(...args);
    window.__brunoPeerConnections.push(pc);
    return pc;
  }
  Patched.prototype = Native.prototype;
  Patched.generateCertificate = Native.generateCertificate;
  window.RTCPeerConnection = Patched;
  window.webkitRTCPeerConnection = Patched;
})();
`;

/**
 * Reads every registered peer connection's stats into a plain array. Runs inside the page because
 * `RTCStatsReport` is a live Map that can't cross the Playwright boundary; the reduction to
 * Bruno's own shape happens in `summarizeRtpStats`, where it stays testable.
 */
const COLLECT_STATS_IN_PAGE = `
async () => {
  const connections = window.__brunoPeerConnections || [];
  const collected = [];
  for (const pc of connections) {
    try {
      const report = await pc.getStats();
      report.forEach((entry) => collected.push(entry));
    } catch (error) {
      // A connection already closed by the script has no stats left to give; the others still do.
    }
  }
  return collected;
}
`;

const isSucceededCandidatePair = (stat) =>
  stat.type === 'candidate-pair' && (stat.nominated === true || stat.state === 'succeeded');

const average = (values) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

/**
 * Reduces raw RTCStats entries to the handful of numbers that describe call quality.
 *
 * Jitter and round-trip time are reported by WebRTC in seconds; they are converted to
 * milliseconds here because every other timing Bruno shows is in milliseconds.
 *
 * Returns nulls rather than zeros when a metric was never reported — "no audio arrived" and
 * "audio arrived with zero jitter" are opposite results, and averaging a missing value as 0 would
 * make a broken call look perfect.
 */
const summarizeRtpStats = (stats) => {
  const inboundAudio = (stats || []).filter((stat) => stat.type === 'inbound-rtp' && stat.kind === 'audio');
  const outboundAudio = (stats || []).filter((stat) => stat.type === 'outbound-rtp' && stat.kind === 'audio');
  const candidatePairs = (stats || []).filter(isSucceededCandidatePair);

  const packetsReceived = inboundAudio.reduce((sum, stat) => sum + (Number(stat.packetsReceived) || 0), 0);
  const packetsLost = inboundAudio.reduce((sum, stat) => sum + (Number(stat.packetsLost) || 0), 0);
  const packetsSent = outboundAudio.reduce((sum, stat) => sum + (Number(stat.packetsSent) || 0), 0);
  const expected = packetsReceived + packetsLost;

  const jitterValues = inboundAudio.map((stat) => Number(stat.jitter)).filter(Number.isFinite);
  const rttValues = candidatePairs.map((stat) => Number(stat.currentRoundTripTime)).filter(Number.isFinite);

  const jitterSeconds = average(jitterValues);
  const rttSeconds = average(rttValues);

  return {
    packetsReceived,
    packetsSent,
    packetsLost,
    packetLossRate: expected > 0 ? packetsLost / expected : null,
    jitterMs: jitterSeconds === null ? null : jitterSeconds * 1000,
    roundTripMs: rttSeconds === null ? null : rttSeconds * 1000
  };
};

/** Averages the per-call media stats across a run, ignoring calls that reported nothing. */
const aggregateMediaStats = (callResults) => {
  const withStats = (callResults || []).map((result) => result?.mediaStats).filter(Boolean);
  if (!withStats.length) return null;

  const collect = (key) => withStats.map((stats) => stats[key]).filter((value) => Number.isFinite(value));

  return {
    callsWithMedia: withStats.filter((stats) => stats.packetsReceived > 0).length,
    avgJitterMs: average(collect('jitterMs')),
    avgRoundTripMs: average(collect('roundTripMs')),
    avgPacketLossRate: average(collect('packetLossRate')),
    totalPacketsReceived: withStats.reduce((sum, stats) => sum + (stats.packetsReceived || 0), 0)
  };
};

module.exports = { PEER_CONNECTION_PROBE, COLLECT_STATS_IN_PAGE, summarizeRtpStats, aggregateMediaStats };
