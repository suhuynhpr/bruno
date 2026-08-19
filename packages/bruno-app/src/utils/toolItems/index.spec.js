import { TOOL_ITEM_SUFFIXES, TOOL_ITEM_LABELS, getDefaultToolItemContent } from './index';

describe('getDefaultToolItemContent', () => {
  it('returns a default perf-test-flow blob with no flows', () => {
    const content = getDefaultToolItemContent('perf-test-flow');
    expect(content.flows).toEqual([]);
    expect(content.config).toEqual({ vus: 10, durationSeconds: 30, rampUpSeconds: 5 });
  });

  it('returns a default webrtc-call-test blob with an inline call script', () => {
    const content = getDefaultToolItemContent('webrtc-call-test');
    expect(content.callScript.mode).toBe('inline');
    expect(content.callScript.code).toContain('placeCall');
    expect(content.config.targetConcurrency).toBe(10);
  });

  it('throws for an unknown item type', () => {
    expect(() => getDefaultToolItemContent('http-request')).toThrow('Unknown tool item type');
  });
});

describe('TOOL_ITEM_SUFFIXES / TOOL_ITEM_LABELS', () => {
  it('has a suffix and label for both known types', () => {
    expect(TOOL_ITEM_SUFFIXES['perf-test-flow']).toBe('.perf-flow.json');
    expect(TOOL_ITEM_SUFFIXES['webrtc-call-test']).toBe('.webrtc-call.json');
    expect(TOOL_ITEM_LABELS['perf-test-flow']).toBe('Perf Test Flow');
    expect(TOOL_ITEM_LABELS['webrtc-call-test']).toBe('WebRTC Call Test');
  });
});
