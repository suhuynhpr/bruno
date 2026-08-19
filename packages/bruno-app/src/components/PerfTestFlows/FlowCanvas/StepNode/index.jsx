import React, { memo } from 'react';
import { useDispatch } from 'react-redux';
import { Handle, Position } from '@xyflow/react';
import { IconX, IconArrowLeft, IconArrowRight } from '@tabler/icons';
import { removeStep } from 'providers/ReduxStore/slices/perfTestFlows';

/**
 * One request in a flow, as a canvas node. State lives on the node (badges, live readings, a
 * threshold verdict color); editing happens in the drawer the node opens when clicked.
 */
const StepNode = ({ data }) => {
  const dispatch = useDispatch();
  const { itemUid, flowUid, step, index, stepCount, disabled, live, isSelected, onMoveStep } = data;

  const captureCount = step.extractVars?.length || 0;
  const assertionCount = step.assertions?.length || 0;
  const hasOwnLimits
    = Number.isFinite(step.thresholds?.p95Ms) || Number.isFinite(step.thresholds?.maxErrorRate);

  const stateClass = live ? ` is-${live.state}` : '';

  return (
    <div
      className={`perf-node perf-step-node${stateClass}${isSelected ? ' is-selected' : ''}`}
      data-testid={`perf-canvas-step-${step.uid}`}
    >
      <div className="perf-node-row">
        {live && <span className={`perf-step-state-dot is-${live.state}`} />}
        <span className="perf-node-title">
          <span className="perf-step-index">{index + 1}</span>
          {step.itemName}
        </span>
        {step.itemType === 'ws-request' && <span className="perf-step-ws-tag">WS</span>}
        {!disabled && (
          <span className="perf-step-actions nodrag">
            <button
              type="button"
              className="perf-step-move"
              disabled={index === 0}
              aria-label="Move step earlier"
              onClick={(e) => {
                // The node's own click handler opens the drawer; reordering must not also select.
                e.stopPropagation();
                onMoveStep?.(flowUid, step.uid, -1);
              }}
              data-testid={`perf-canvas-step-move-left-${step.uid}`}
            >
              <IconArrowLeft size={12} />
            </button>
            <button
              type="button"
              className="perf-step-move"
              disabled={index === stepCount - 1}
              aria-label="Move step later"
              onClick={(e) => {
                e.stopPropagation();
                onMoveStep?.(flowUid, step.uid, 1);
              }}
              data-testid={`perf-canvas-step-move-right-${step.uid}`}
            >
              <IconArrowRight size={12} />
            </button>
            <IconX
              size={12}
              className="perf-node-remove"
              onClick={(e) => {
                e.stopPropagation();
                dispatch(removeStep({ itemUid, flowUid, stepUid: step.uid }));
              }}
              data-testid={`perf-canvas-step-remove-${step.uid}`}
            />
          </span>
        )}
      </div>

      {(captureCount > 0 || assertionCount > 0 || hasOwnLimits) && (
        <div className="perf-node-row perf-step-badges">
          {captureCount > 0 && <span className="perf-step-badge">{captureCount} capture{captureCount === 1 ? '' : 's'}</span>}
          {assertionCount > 0 && (
            <span className="perf-step-badge">{assertionCount} assertion{assertionCount === 1 ? '' : 's'}</span>
          )}
          {hasOwnLimits && <span className="perf-step-badge">own limits</span>}
        </div>
      )}

      {live && (
        <div className="perf-node-row perf-step-live" data-testid={`perf-canvas-step-live-${step.uid}`}>
          <span>p95 {live.p95Ms.toFixed(0)} ms</span>
          <span>err {(live.errorRate * 100).toFixed(1)}%</span>
          <span>{live.requestCount} reqs</span>
        </div>
      )}

      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <Handle id="capture-in" type="target" position={Position.Bottom} className="perf-capture-handle is-in" />
      <Handle id="capture-out" type="source" position={Position.Bottom} className="perf-capture-handle is-out" />
    </div>
  );
};

export default memo(StepNode);
