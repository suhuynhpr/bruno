import React, { memo } from 'react';
import { useDispatch } from 'react-redux';
import { Handle, Position } from '@xyflow/react';
import { IconX, IconCopy } from '@tabler/icons';
import { uuid } from 'utils/common';
import { renameFlow, setFlowWeight, removeFlow, duplicateFlow } from 'providers/ReduxStore/slices/perfTestFlows';

/** A flow's lane header: its name and traffic share, editable in place on the canvas. */
const FlowHeadNode = ({ data }) => {
  const dispatch = useDispatch();
  const { itemUid, flow, disabled } = data;

  return (
    <div className="perf-node perf-flow-head-node" data-testid={`perf-canvas-flow-${flow.uid}`}>
      <div className="perf-node-row">
        <input
          className="perf-flow-name-input nodrag"
          value={flow.name}
          disabled={disabled}
          onChange={(e) => dispatch(renameFlow({ itemUid, flowUid: flow.uid, name: e.target.value }))}
          data-testid={`perf-canvas-flow-name-${flow.uid}`}
        />
        {!disabled && (
          <span className="perf-step-actions nodrag">
            <IconCopy
              size={12}
              className="perf-node-duplicate"
              aria-label={`Duplicate ${flow.name}`}
              onClick={() =>
                dispatch(duplicateFlow({
                  itemUid,
                  flowUid: flow.uid,
                  uid: uuid(),
                  stepUids: flow.steps.map(() => uuid())
                }))}
              data-testid={`perf-canvas-flow-duplicate-${flow.uid}`}
            />
            <IconX
              size={12}
              className="perf-node-remove"
              onClick={() => dispatch(removeFlow({ itemUid, flowUid: flow.uid }))}
              data-testid={`perf-canvas-flow-remove-${flow.uid}`}
            />
          </span>
        )}
      </div>
      <div className="perf-node-row">
        <input
          type="number"
          min="0"
          max="100"
          className="perf-flow-weight-input nodrag"
          value={flow.weightPercent}
          disabled={disabled}
          onChange={(e) =>
            dispatch(setFlowWeight({ itemUid, flowUid: flow.uid, weightPercent: Number(e.target.value) || 0 }))}
          data-testid={`perf-canvas-flow-weight-${flow.uid}`}
        />
        <span className="perf-node-subline">% of traffic</span>
      </div>
      <div className="perf-flow-weight-bar">
        <div className="perf-flow-weight-bar-fill" style={{ width: `${Math.min(flow.weightPercent, 100)}%` }} />
      </div>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
};

export default memo(FlowHeadNode);
