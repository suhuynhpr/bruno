import { buildGraph, captureEdgesOf, liveByStep } from './graph';
import { createDurationStats, recordMetricPoint } from '@usebruno/perf';

const step = (uid, overrides = {}) => ({ uid, itemName: uid, extractVars: [], ...overrides });

const flow = (uid, steps, overrides = {}) => ({ uid, name: uid, weightPercent: 50, steps, ...overrides });

describe('buildGraph', () => {
  it('lays each flow on its own lane with steps chained left to right', () => {
    const flows = [flow('f1', [step('s1'), step('s2')]), flow('f2', [step('s3')])];

    const { nodes, edges } = buildGraph({ flows });

    const byId = Object.fromEntries(nodes.map((node) => [node.id, node]));
    expect(byId['flow-f1'].position.y).toBe(byId['step-s1'].position.y);
    expect(byId['flow-f2'].position.y).toBeGreaterThan(byId['flow-f1'].position.y);
    expect(byId['step-s2'].position.x).toBeGreaterThan(byId['step-s1'].position.x);

    expect(edges).toContainEqual(expect.objectContaining({ source: 'flow-f1', target: 'step-s1' }));
    expect(edges).toContainEqual(expect.objectContaining({ source: 'step-s1', target: 'step-s2' }));
  });

  it('labels the edge from the load node with the flow traffic share', () => {
    const { edges } = buildGraph({ flows: [flow('f1', [], { weightPercent: 25 })] });

    expect(edges).toContainEqual(expect.objectContaining({ source: 'load', target: 'flow-f1', label: '25%' }));
  });

  it('animates traffic and chain edges only while a run is active', () => {
    const flows = [flow('f1', [step('s1')])];

    const idle = buildGraph({ flows, isActive: false });
    const running = buildGraph({ flows, isActive: true });

    expect(idle.edges.find((e) => e.id === 'e-f1-0').animated).toBe(false);
    expect(running.edges.find((e) => e.id === 'e-f1-0').animated).toBe(true);
  });

  it('omits the add-step node while the run is active', () => {
    const flows = [flow('f1', [step('s1')])];

    const editable = buildGraph({ flows, disabled: false });
    const locked = buildGraph({ flows, disabled: true });

    expect(editable.nodes.some((node) => node.id === 'add-f1')).toBe(true);
    expect(locked.nodes.some((node) => node.id === 'add-f1')).toBe(false);
  });

  it('marks only the selected step node as selected', () => {
    const flows = [flow('f1', [step('s1'), step('s2')])];

    const { nodes } = buildGraph({ flows, selectedStepUid: 's2' });

    expect(nodes.find((node) => node.id === 'step-s1').data.isSelected).toBe(false);
    expect(nodes.find((node) => node.id === 'step-s2').data.isSelected).toBe(true);
  });

  it('wires capture edges through the dedicated bottom handles', () => {
    const flows = [flow('f1', [step('s1'), step('s2')])];
    const captures = [{ sourceStepUid: 's1', targetStepUid: 's2', name: 'token' }];

    const { edges } = buildGraph({ flows, captures });

    expect(edges).toContainEqual(
      expect.objectContaining({
        source: 'step-s1',
        target: 'step-s2',
        sourceHandle: 'capture-out',
        targetHandle: 'capture-in',
        label: '{{token}}'
      })
    );
  });
});

describe('captureEdgesOf', () => {
  it('links an extracted variable to the later steps whose request content references it', () => {
    const flows = [
      flow('f1', [
        step('s1', { extractVars: [{ name: 'token', source: 'body', path: 'data.token' }] }),
        step('s2'),
        step('s3')
      ])
    ];
    const contentByStepUid = { s2: '{ "auth": "{{token}}" }', s3: 'no reference here' };

    expect(captureEdgesOf(flows, contentByStepUid)).toEqual([
      { sourceStepUid: 's1', targetStepUid: 's2', name: 'token' }
    ]);
  });

  it('never links backwards to steps that run before the capture', () => {
    const flows = [
      flow('f1', [
        step('s1'),
        step('s2', { extractVars: [{ name: 'id', source: 'body', path: 'id' }] })
      ])
    ];
    const contentByStepUid = { s1: 'uses {{id}}' };

    expect(captureEdgesOf(flows, contentByStepUid)).toEqual([]);
  });
});

describe('liveByStep', () => {
  const statsWithDurations = (durationsMs, { failed = 0 } = {}) => {
    const stats = createDurationStats();
    durationsMs.forEach((value, index) => {
      recordMetricPoint(stats, { metric: 'http_req_duration', value, timeMs: index * 1000 });
    });
    for (let i = 0; i < durationsMs.length; i++) {
      recordMetricPoint(stats, { metric: 'http_req_failed', value: i < failed ? 1 : 0, timeMs: i * 1000 });
    }
    return stats;
  };

  it('flags a step whose p95 exceeds its own limit as breached', () => {
    const flows = [flow('f1', [step('slow', { thresholds: { p95Ms: 100 } })])];
    const statsByEndpoint = { slow: statsWithDurations([300, 320, 310]) };

    const map = liveByStep(flows, statsByEndpoint, { p95Ms: 5000, maxErrorRate: 1 });

    expect(map.slow.state).toBe('breach');
  });

  it('falls back to the run-wide thresholds when the step declares none', () => {
    const flows = [flow('f1', [step('fast')])];
    const statsByEndpoint = { fast: statsWithDurations([10, 12, 11]) };

    const map = liveByStep(flows, statsByEndpoint, { p95Ms: 500, maxErrorRate: 0.01 });

    expect(map.fast.state).toBe('ok');
  });

  it('reports no reading for a step the run has not touched yet', () => {
    const flows = [flow('f1', [step('untouched')])];

    expect(liveByStep(flows, {}, { p95Ms: 500 })).toEqual({});
  });
});
