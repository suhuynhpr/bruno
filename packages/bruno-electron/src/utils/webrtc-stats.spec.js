const { summarizeRtpStats, aggregateMediaStats, PEER_CONNECTION_PROBE } = require('./webrtc-stats');

const inboundAudio = (overrides = {}) => ({
  type: 'inbound-rtp',
  kind: 'audio',
  packetsReceived: 500,
  packetsLost: 0,
  jitter: 0.004,
  ...overrides
});

describe('summarizeRtpStats', () => {
  it('converts jitter and round-trip time from seconds to milliseconds', () => {
    const summary = summarizeRtpStats([
      inboundAudio({ jitter: 0.012 }),
      { type: 'candidate-pair', nominated: true, currentRoundTripTime: 0.045 }
    ]);

    expect(summary.jitterMs).toBeCloseTo(12);
    expect(summary.roundTripMs).toBeCloseTo(45);
  });

  it('derives packet loss from received plus lost, not from received alone', () => {
    const summary = summarizeRtpStats([inboundAudio({ packetsReceived: 900, packetsLost: 100 })]);

    expect(summary.packetsLost).toBe(100);
    expect(summary.packetLossRate).toBeCloseTo(0.1);
  });

  it('counts outbound audio packets separately from inbound', () => {
    const summary = summarizeRtpStats([
      inboundAudio({ packetsReceived: 10 }),
      { type: 'outbound-rtp', kind: 'audio', packetsSent: 42 }
    ]);

    expect(summary.packetsReceived).toBe(10);
    expect(summary.packetsSent).toBe(42);
  });

  it('ignores video streams so audio quality is not diluted', () => {
    const summary = summarizeRtpStats([
      inboundAudio({ packetsReceived: 100, jitter: 0.001 }),
      { type: 'inbound-rtp', kind: 'video', packetsReceived: 9000, jitter: 0.5 }
    ]);

    expect(summary.packetsReceived).toBe(100);
    expect(summary.jitterMs).toBeCloseTo(1);
  });

  it('accepts a candidate pair reported as succeeded rather than nominated', () => {
    const summary = summarizeRtpStats([{ type: 'candidate-pair', state: 'succeeded', currentRoundTripTime: 0.02 }]);

    expect(summary.roundTripMs).toBeCloseTo(20);
  });

  it('ignores candidate pairs that never succeeded', () => {
    const summary = summarizeRtpStats([
      { type: 'candidate-pair', state: 'failed', currentRoundTripTime: 9 },
      { type: 'candidate-pair', state: 'succeeded', currentRoundTripTime: 0.03 }
    ]);

    expect(summary.roundTripMs).toBeCloseTo(30);
  });

  it('reports null rather than zero when no audio ever arrived', () => {
    const summary = summarizeRtpStats([{ type: 'candidate-pair', nominated: true, currentRoundTripTime: 0.01 }]);

    expect(summary.packetsReceived).toBe(0);
    expect(summary.packetLossRate).toBeNull();
    expect(summary.jitterMs).toBeNull();
  });

  it('reports null round-trip time when no candidate pair succeeded', () => {
    expect(summarizeRtpStats([inboundAudio()]).roundTripMs).toBeNull();
  });

  it('handles an empty or missing report without throwing', () => {
    expect(summarizeRtpStats([]).packetsReceived).toBe(0);
    expect(summarizeRtpStats(undefined).jitterMs).toBeNull();
  });
});

describe('aggregateMediaStats', () => {
  it('returns null when no call reported media', () => {
    expect(aggregateMediaStats([{ callId: 'c1', mediaStats: null }])).toBeNull();
    expect(aggregateMediaStats([])).toBeNull();
  });

  it('averages across the calls that did report media', () => {
    const aggregate = aggregateMediaStats([
      { mediaStats: { jitterMs: 10, roundTripMs: 40, packetLossRate: 0.1, packetsReceived: 100 } },
      { mediaStats: { jitterMs: 20, roundTripMs: 60, packetLossRate: 0.3, packetsReceived: 300 } },
      { mediaStats: null }
    ]);

    expect(aggregate.avgJitterMs).toBeCloseTo(15);
    expect(aggregate.avgRoundTripMs).toBeCloseTo(50);
    expect(aggregate.avgPacketLossRate).toBeCloseTo(0.2);
    expect(aggregate.totalPacketsReceived).toBe(400);
    expect(aggregate.callsWithMedia).toBe(2);
  });

  it('skips a null metric in the average instead of counting it as zero', () => {
    const aggregate = aggregateMediaStats([
      { mediaStats: { jitterMs: 10, roundTripMs: null, packetLossRate: null, packetsReceived: 100 } },
      { mediaStats: { jitterMs: 30, roundTripMs: 50, packetLossRate: 0.2, packetsReceived: 100 } }
    ]);

    expect(aggregate.avgJitterMs).toBeCloseTo(20);
    expect(aggregate.avgRoundTripMs).toBeCloseTo(50);
    expect(aggregate.avgPacketLossRate).toBeCloseTo(0.2);
  });

  it('does not count a connected-but-silent call as having media', () => {
    const aggregate = aggregateMediaStats([
      { mediaStats: { jitterMs: null, roundTripMs: 30, packetLossRate: null, packetsReceived: 0 } }
    ]);

    expect(aggregate.callsWithMedia).toBe(0);
    expect(aggregate.totalPacketsReceived).toBe(0);
  });
});

describe('PEER_CONNECTION_PROBE', () => {
  it('registers every constructed peer connection on the page', () => {
    const constructed = [];
    class FakePeerConnection {
      constructor(config) {
        this.config = config;
        constructed.push(this);
      }
    }
    const window = { RTCPeerConnection: FakePeerConnection };

    new Function('window', PEER_CONNECTION_PROBE)(window);
    const first = new window.RTCPeerConnection({ iceServers: [] });

    expect(window.__brunoPeerConnections).toEqual([first]);
    expect(first).toBeInstanceOf(FakePeerConnection);
  });

  it('does nothing on a page without WebRTC support', () => {
    const window = {};

    expect(() => new Function('window', PEER_CONNECTION_PROBE)(window)).not.toThrow();
    expect(window.__brunoPeerConnections).toBeUndefined();
  });
});
