import { nameTagFor, summaryFromStats } from '@usebruno/perf';

/**
 * The canvas layout as data: which nodes exist, where they sit, and which edges join them.
 *
 * Positions are derived from the flows every render rather than stored, because the topology is
 * fixed — one lane per flow, steps in sequence — so there is nothing a user could express by
 * dragging that the flows themselves don't already say. Deriving also means nothing has to be
 * persisted to the .perf-flow.json for the canvas to work.
 */

const LANE_HEIGHT = 190;
const LOAD_NODE_X = 0;
const FLOW_HEAD_X = 240;
const FIRST_STEP_X = 510;
const STEP_SPACING_X = 280;

/** How close a reading may get to its limit before the node is flagged as approaching it. */
const WARN_RATIO = 0.8;

const stepNodeId = (step) => `step-${step.uid}`;

/**
 * Live per-step readings keyed by step uid, with a verdict against the limits that apply to it.
 *
 * Stats arrive keyed by k6's `name` tag, so the mapping back to steps reuses `nameTagFor` — the
 * same derivation the script and the results tables use — rather than re-deriving the key here.
 */
const liveByStep = (flows, statsByEndpoint, defaultThresholds) => {
  const map = {};
  if (!statsByEndpoint) return map;

  for (const flow of flows || []) {
    (flow.steps || []).forEach((step, stepIndex) => {
      const stats = statsByEndpoint[nameTagFor(step, stepIndex)];
      if (!stats) return;
      const summary = summaryFromStats(stats);
      if (!summary.requestCount) return;

      const p95Limit = Number.isFinite(step.thresholds?.p95Ms) ? step.thresholds.p95Ms : defaultThresholds?.p95Ms;
      const errorLimit = Number.isFinite(step.thresholds?.maxErrorRate)
        ? step.thresholds.maxErrorRate
        : defaultThresholds?.maxErrorRate;

      const p95Breached = Number.isFinite(p95Limit) && summary.p95Ms > p95Limit;
      const errorBreached = Number.isFinite(errorLimit) && summary.errorRate > errorLimit;
      const p95Near = Number.isFinite(p95Limit) && summary.p95Ms > p95Limit * WARN_RATIO;
      const errorNear = Number.isFinite(errorLimit) && errorLimit > 0 && summary.errorRate > errorLimit * WARN_RATIO;

      map[step.uid] = {
        p95Ms: summary.p95Ms,
        errorRate: summary.errorRate,
        requestCount: summary.requestCount,
        state: p95Breached || errorBreached ? 'breach' : p95Near || errorNear ? 'warn' : 'ok'
      };
    });
  }

  return map;
};

/**
 * The capture-variable wiring: which later steps consume a variable an earlier step extracts.
 *
 * This is the one genuinely graph-shaped relationship in a flow — the list UI cannot show it at
 * all. Consumption is detected by looking for `{{name}}` in the step's request content (url +
 * body), which the caller resolves since only it can reach the collection tree.
 */
const captureEdgesOf = (flows, contentByStepUid) => {
  const edges = [];

  for (const flow of flows || []) {
    const steps = flow.steps || [];
    steps.forEach((step, stepIndex) => {
      for (const extractVar of step.extractVars || []) {
        const reference = `{{${extractVar.name}}}`;
        for (let laterIndex = stepIndex + 1; laterIndex < steps.length; laterIndex++) {
          const consumer = steps[laterIndex];
          if ((contentByStepUid?.[consumer.uid] || '').includes(reference)) {
            edges.push({ sourceStepUid: step.uid, targetStepUid: consumer.uid, name: extractVar.name });
          }
        }
      }
    });
  }

  return edges;
};

const buildGraph = ({
  itemUid,
  flows = [],
  config,
  disabled = false,
  isActive = false,
  liveByStepUid = {},
  captures = [],
  selectedStepUid = null,
  requestItems = [],
  collectionPathname = null,
  onStepAdded = null,
  onMoveStep = null
}) => {
  const laneCount = Math.max(flows.length, 1);
  const nodes = [];
  const edges = [];

  nodes.push({
    id: 'load',
    type: 'perfLoad',
    position: { x: LOAD_NODE_X, y: ((laneCount - 1) * LANE_HEIGHT) / 2 },
    data: { config, laneCount: flows.length },
    draggable: false
  });

  flows.forEach((flow, flowIndex) => {
    const laneY = flowIndex * LANE_HEIGHT;
    const headId = `flow-${flow.uid}`;

    nodes.push({
      id: headId,
      type: 'perfFlowHead',
      position: { x: FLOW_HEAD_X, y: laneY },
      data: { itemUid, flow, disabled },
      draggable: false
    });

    edges.push({
      id: `e-load-${flow.uid}`,
      source: 'load',
      target: headId,
      label: `${flow.weightPercent}%`,
      animated: isActive,
      className: 'perf-edge-traffic'
    });

    const steps = flow.steps || [];
    steps.forEach((step, stepIndex) => {
      nodes.push({
        id: stepNodeId(step),
        type: 'perfStep',
        position: { x: FIRST_STEP_X + stepIndex * STEP_SPACING_X, y: laneY },
        data: {
          itemUid,
          flowUid: flow.uid,
          step,
          index: stepIndex,
          stepCount: steps.length,
          disabled,
          live: liveByStepUid[step.uid] || null,
          isSelected: step.uid === selectedStepUid,
          onMoveStep
        },
        draggable: false
      });

      edges.push({
        id: `e-${flow.uid}-${stepIndex}`,
        source: stepIndex === 0 ? headId : stepNodeId(steps[stepIndex - 1]),
        target: stepNodeId(step),
        animated: isActive,
        className: 'perf-edge-chain'
      });
    });

    if (!disabled) {
      const addId = `add-${flow.uid}`;
      nodes.push({
        id: addId,
        type: 'perfAddStep',
        position: { x: FIRST_STEP_X + steps.length * STEP_SPACING_X, y: laneY },
        data: { itemUid, flowUid: flow.uid, stepCount: steps.length, requestItems, collectionPathname, onStepAdded },
        draggable: false
      });
      edges.push({
        id: `e-add-${flow.uid}`,
        source: steps.length === 0 ? headId : stepNodeId(steps[steps.length - 1]),
        target: addId,
        className: 'perf-edge-add'
      });
    }
  });

  for (const capture of captures) {
    edges.push({
      id: `cap-${capture.sourceStepUid}-${capture.name}-${capture.targetStepUid}`,
      source: `step-${capture.sourceStepUid}`,
      target: `step-${capture.targetStepUid}`,
      sourceHandle: 'capture-out',
      targetHandle: 'capture-in',
      label: `{{${capture.name}}}`,
      className: 'perf-edge-capture'
    });
  }

  return { nodes, edges, laneCount };
};

export { buildGraph, captureEdgesOf, liveByStep, LANE_HEIGHT };
