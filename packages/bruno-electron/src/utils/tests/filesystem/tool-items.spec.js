const { getToolItemType, getToolItemSuffix, stripToolItemSuffix } = require('../../filesystem');

describe('getToolItemType', () => {
  it('recognizes a perf-test-flow file by its compound suffix', () => {
    expect(getToolItemType('Load Test.perf-flow.json')).toBe('perf-test-flow');
  });

  it('recognizes a webrtc-call-test file by its compound suffix', () => {
    expect(getToolItemType('Support Line.webrtc-call.json')).toBe('webrtc-call-test');
  });

  it('is case-insensitive', () => {
    expect(getToolItemType('Load Test.PERF-FLOW.JSON')).toBe('perf-test-flow');
  });

  it('returns null for a plain .json file', () => {
    expect(getToolItemType('config.json')).toBeNull();
  });

  it('returns null for a request file', () => {
    expect(getToolItemType('Get Users.bru')).toBeNull();
  });

  it('returns null for empty/non-string input', () => {
    expect(getToolItemType('')).toBeNull();
    expect(getToolItemType(null)).toBeNull();
  });
});

describe('getToolItemSuffix', () => {
  it('returns the suffix for a known tool item type', () => {
    expect(getToolItemSuffix('perf-test-flow')).toBe('.perf-flow.json');
    expect(getToolItemSuffix('webrtc-call-test')).toBe('.webrtc-call.json');
  });

  it('returns null for an unknown type', () => {
    expect(getToolItemSuffix('http-request')).toBeNull();
  });
});

describe('stripToolItemSuffix', () => {
  it('strips the compound suffix to recover the item name', () => {
    expect(stripToolItemSuffix('Load Test.perf-flow.json')).toBe('Load Test');
    expect(stripToolItemSuffix('Support Line.webrtc-call.json')).toBe('Support Line');
  });

  it('returns the filename unchanged when it has no tool item suffix', () => {
    expect(stripToolItemSuffix('Get Users.bru')).toBe('Get Users.bru');
  });
});
