import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import get from 'lodash/get';
import { ReactFlow, Background, Controls, MiniMap } from '@xyflow/react';
import { IconX } from '@tabler/icons';
import { useTheme } from 'providers/Theme';
import { reorderSteps } from 'providers/ReduxStore/slices/perfTestFlows';
import { flattenItems } from 'utils/collections/index';
import { findStepItem } from 'utils/perfTest/findStepItem';
import StepBodyEditor from '../StepBodyEditor';
import StepConfigSections from '../StepConfigSections';
import LoadNode from './LoadNode';
import FlowHeadNode from './FlowHeadNode';
import StepNode from './StepNode';
import AddStepNode from './AddStepNode';
import { buildGraph, captureEdgesOf, liveByStep, LANE_HEIGHT } from './graph';
import StyledWrapper from './StyledWrapper';

const nodeTypes = {
  perfLoad: LoadNode,
  perfFlowHead: FlowHeadNode,
  perfStep: StepNode,
  perfAddStep: AddStepNode
};

/** Room above the lanes for panning slack, plus the controls strip below them. */
const CANVAS_PAD_PX = 150;
const CANVAS_MIN_PX = 340;
const CANVAS_MAX_PX = 620;

/**
 * The flows as an n8n-style node canvas: one lane per flow, traffic fanning out of the load node,
 * capture variables drawn as the dependencies they are, and live per-endpoint readings on the
 * nodes while a run is active. Clicking a step opens the same configuration the list editor has.
 */
const FlowCanvas = ({ itemUid, collection, flows, config, disabled, isActive, statsByEndpoint, onAddFlow }) => {
  const dispatch = useDispatch();
  const { displayedTheme } = useTheme();
  const [selectedStepUid, setSelectedStepUid] = useState(null);
  const [flowInstance, setFlowInstance] = useState(null);

  const requestItems = useMemo(
    () => flattenItems(collection.items).filter((item) => item.type === 'http-request' || item.type === 'ws-request'),
    [collection.items]
  );

  // What each step sends (url + body), for detecting which later steps consume a captured
  // variable. Resolved here because only the component can reach the collection tree.
  const contentByStepUid = useMemo(() => {
    const map = {};
    for (const flow of flows) {
      for (const step of flow.steps || []) {
        const item = findStepItem(collection, step);
        if (!item) continue;
        const source = item.draft ? item.draft : item;
        map[step.uid] = `${get(source, 'request.url', '')} ${JSON.stringify(get(source, 'request.body') || '')}`;
      }
    }
    return map;
  }, [flows, collection]);

  const captures = useMemo(() => captureEdgesOf(flows, contentByStepUid), [flows, contentByStepUid]);

  const liveByStepUid = useMemo(
    () => liveByStep(flows, statsByEndpoint, config.thresholds),
    [flows, statsByEndpoint, config.thresholds]
  );

  const handleStepAdded = useCallback((stepUid) => setSelectedStepUid(stepUid), []);

  const handleMoveStep = useCallback(
    (flowUid, stepUid, direction) => {
      const flow = flows.find((f) => f.uid === flowUid);
      if (!flow) return;
      const from = flow.steps.findIndex((step) => step.uid === stepUid);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= flow.steps.length) return;
      const steps = [...flow.steps];
      [steps[from], steps[to]] = [steps[to], steps[from]];
      dispatch(reorderSteps({ itemUid, flowUid, steps }));
    },
    [dispatch, itemUid, flows]
  );

  const { nodes, edges, laneCount } = useMemo(
    () =>
      buildGraph({
        itemUid,
        flows,
        config,
        disabled,
        isActive,
        liveByStepUid,
        captures,
        selectedStepUid,
        requestItems,
        collectionPathname: collection.pathname,
        onStepAdded: handleStepAdded,
        onMoveStep: handleMoveStep
      }),
    [itemUid, flows, config, disabled, isActive, liveByStepUid, captures, selectedStepUid, requestItems, collection.pathname, handleStepAdded, handleMoveStep]
  );

  const selected = useMemo(() => {
    for (const flow of flows) {
      const step = (flow.steps || []).find((s) => s.uid === selectedStepUid);
      if (step) return { flow, step };
    }
    return null;
  }, [flows, selectedStepUid]);

  const handleNodeClick = useCallback((event, node) => {
    if (node.type !== 'perfStep') return;
    setSelectedStepUid((current) => (current === node.data.step.uid ? null : node.data.step.uid));
  }, []);

  const handlePaneClick = useCallback(() => setSelectedStepUid(null), []);

  // The viewport is external to React: when the graph gains or loses nodes the pane has to be told
  // to re-frame itself, or a lane growing rightward walks out of view one step at a time.
  const nodeCount = nodes.length;
  useEffect(() => {
    if (!flowInstance) return;
    flowInstance.fitView({ padding: 0.15, maxZoom: 1, duration: 300 });
  }, [flowInstance, nodeCount]);

  const height = Math.min(Math.max(laneCount * LANE_HEIGHT + CANVAS_PAD_PX, CANVAS_MIN_PX), CANVAS_MAX_PX);

  return (
    <StyledWrapper>
      <div className="perf-canvas" style={{ height }} data-testid="perf-flow-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode={displayedTheme}
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
          minZoom={0.3}
          maxZoom={1.5}
          nodesDraggable={false}
          nodesConnectable={false}
          onInit={setFlowInstance}
          onNodeClick={handleNodeClick}
          onPaneClick={handlePaneClick}
        >
          <Background gap={18} size={1.4} />
          <Controls showInteractive={false} />
          {laneCount > 1 && <MiniMap pannable zoomable />}
        </ReactFlow>
        {flows.length === 0 && (
          <div className="perf-canvas-empty" data-testid="perf-canvas-empty">
            <p>A flow is a sequence of requests each virtual user repeats for the whole run.</p>
            {!disabled && (
              <button type="button" className="perf-canvas-empty-add" onClick={onAddFlow}>
                Add your first flow
              </button>
            )}
          </div>
        )}
      </div>

      {selected && (
        <div className="perf-canvas-drawer" data-testid="perf-canvas-drawer">
          <div className="perf-canvas-drawer-head">
            <span className="perf-canvas-drawer-title">
              {selected.flow.name} · {selected.step.itemName}
            </span>
            <IconX
              size={14}
              className="perf-canvas-drawer-close"
              onClick={() => setSelectedStepUid(null)}
              data-testid="perf-canvas-drawer-close"
            />
          </div>
          <StepBodyEditor collection={collection} step={selected.step} disabled={disabled} />
          <StepConfigSections itemUid={itemUid} flowUid={selected.flow.uid} step={selected.step} disabled={disabled} />
        </div>
      )}
    </StyledWrapper>
  );
};

export default FlowCanvas;
