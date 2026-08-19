const { buildStages, clampRampUpSeconds } = require('./stages');

describe('clampRampUpSeconds', () => {
  it('leaves a ramp-up that fits within the duration unchanged', () => {
    expect(clampRampUpSeconds(10, 60)).toBe(10);
  });

  it('clamps a ramp-up that would leave no room for a sustain stage', () => {
    expect(clampRampUpSeconds(10, 10)).toBe(4);
  });

  it('never returns a negative value', () => {
    expect(clampRampUpSeconds(-5, 60)).toBe(0);
  });
});

describe('buildStages', () => {
  it('produces a single sustain stage when there is no ramp-up', () => {
    expect(buildStages({ rampUpSeconds: 0, durationSeconds: 60, vus: 20 })).toEqual([
      { duration: '60s', target: 20 }
    ]);
  });

  it('produces ramp-up, sustain, and ramp-down stages', () => {
    expect(buildStages({ rampUpSeconds: 10, durationSeconds: 60, vus: 10 })).toEqual([
      { duration: '10s', target: 10 },
      { duration: '40s', target: 10 },
      { duration: '10s', target: 0 }
    ]);
  });

  it('clamps an oversized ramp-up before building stages', () => {
    expect(buildStages({ rampUpSeconds: 10, durationSeconds: 10, vus: 10 })).toEqual([
      { duration: '4s', target: 10 },
      { duration: '2s', target: 10 },
      { duration: '4s', target: 0 }
    ]);
  });
});
