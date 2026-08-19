const { buildScenario, validateLoadProfile, readLoadModel } = require('./load-profile');

describe('readLoadModel', () => {
  it('defaults to the VU model so existing configs keep their behaviour', () => {
    expect(readLoadModel({})).toBe('vus');
    expect(readLoadModel(undefined)).toBe('vus');
  });

  it('falls back to the default rather than trusting an unrecognised value', () => {
    expect(readLoadModel({ loadModel: 'nonsense' })).toBe('vus');
  });
});

describe('validateLoadProfile', () => {
  it('rejects an unknown load model', () => {
    expect(() => validateLoadProfile({ loadModel: 'threads' })).toThrow(/Unknown load model "threads"/);
  });

  it('rejects an unknown stage mode', () => {
    expect(() => validateLoadProfile({ stageMode: 'wave' })).toThrow(/Unknown stage mode "wave"/);
  });

  it('rejects custom stages that were selected but never defined', () => {
    expect(() => validateLoadProfile({ stageMode: 'custom', customStages: [] })).toThrow(/add at least one stage/);
  });

  it('accepts a fully default config', () => {
    expect(() => validateLoadProfile({})).not.toThrow();
  });
});

describe('buildScenario - vus model', () => {
  it('produces a ramping-vus scenario from the derived stages', () => {
    const scenario = buildScenario({ config: { vus: 10, durationSeconds: 60, rampUpSeconds: 10 }, exec: 'default' });

    expect(scenario).toEqual({
      executor: 'ramping-vus',
      exec: 'default',
      startVUs: 0,
      stages: [
        { duration: '10s', target: 10 },
        { duration: '40s', target: 10 },
        { duration: '10s', target: 0 }
      ]
    });
  });
});

describe('buildScenario - arrival-rate model', () => {
  it('holds a request rate and pre-allocates VUs from the peak rate', () => {
    const scenario = buildScenario({
      config: { loadModel: 'arrival-rate', targetRate: 200, durationSeconds: 60, rampUpSeconds: 0 },
      exec: 'default'
    });

    expect(scenario).toEqual({
      executor: 'ramping-arrival-rate',
      exec: 'default',
      startRate: 0,
      timeUnit: '1s',
      preAllocatedVUs: 200,
      maxVUs: 800,
      stages: [{ duration: '60s', target: 200 }]
    });
  });

  it('scales the rate by a flow share instead of splitting whole VUs', () => {
    const scenario = buildScenario({
      config: { loadModel: 'arrival-rate', targetRate: 100, durationSeconds: 30, rampUpSeconds: 0 },
      exec: 'flow_a',
      share: 0.25
    });

    expect(scenario.stages).toEqual([{ duration: '30s', target: 25 }]);
    expect(scenario.preAllocatedVUs).toBe(25);
  });
});

describe('buildScenario - custom stages', () => {
  const spike = [
    { durationSeconds: 30, target: 10 },
    { durationSeconds: 10, target: 500 },
    { durationSeconds: 30, target: 10 }
  ];

  it('uses the user-drawn stages verbatim for a single-share scenario', () => {
    const scenario = buildScenario({
      config: { stageMode: 'custom', customStages: spike, vus: 10 },
      exec: 'default'
    });

    expect(scenario.stages).toEqual([
      { duration: '30s', target: 10 },
      { duration: '10s', target: 500 },
      { duration: '30s', target: 10 }
    ]);
  });

  it('scales every custom stage by the share so the profile shape survives the split', () => {
    const scenario = buildScenario({
      config: { loadModel: 'arrival-rate', stageMode: 'custom', customStages: spike },
      exec: 'flow_a',
      share: 0.5
    });

    expect(scenario.stages).toEqual([
      { duration: '30s', target: 5 },
      { duration: '10s', target: 250 },
      { duration: '30s', target: 5 }
    ]);
  });

  it('pre-allocates from the peak of a custom ramp, not its final stage', () => {
    const scenario = buildScenario({
      config: { loadModel: 'arrival-rate', stageMode: 'custom', customStages: spike },
      exec: 'default'
    });

    expect(scenario.preAllocatedVUs).toBe(500);
  });

  it('floors a stage at one second so k6 never receives a zero-length stage', () => {
    const scenario = buildScenario({
      config: { stageMode: 'custom', customStages: [{ durationSeconds: 0, target: 5 }] },
      exec: 'default'
    });

    expect(scenario.stages).toEqual([{ duration: '1s', target: 5 }]);
  });

  it('keeps a zero target, which is how a custom profile expresses a drain to idle', () => {
    const scenario = buildScenario({
      config: { stageMode: 'custom', customStages: [{ durationSeconds: 5, target: 0 }] },
      exec: 'default'
    });

    expect(scenario.stages).toEqual([{ duration: '5s', target: 0 }]);
  });
});
