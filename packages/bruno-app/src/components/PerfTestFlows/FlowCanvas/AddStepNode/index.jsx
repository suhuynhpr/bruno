import React, { memo } from 'react';
import { useDispatch } from 'react-redux';
import { Handle, Position } from '@xyflow/react';
import { uuid } from 'utils/common';
import { getRelativePathWithinBasePath } from 'utils/common/path';
import { addStep } from 'providers/ReduxStore/slices/perfTestFlows';

/** The lane's trailing "+" node: picking a request appends it as the flow's next step. */
const AddStepNode = ({ data }) => {
  const dispatch = useDispatch();
  const { itemUid, flowUid, requestItems, collectionPathname, onStepAdded } = data;

  const handleAddStep = (e) => {
    const stepItemUid = e.target.value;
    if (!stepItemUid) return;
    const requestItem = requestItems.find((item) => item.uid === stepItemUid);
    const stepUid = uuid();
    dispatch(addStep({
      itemUid,
      flowUid,
      uid: stepUid,
      stepItemUid,
      itemName: requestItem.name,
      itemPathname: getRelativePathWithinBasePath(collectionPathname, requestItem.pathname, true),
      itemType: requestItem.type
    }));
    // A just-added step is the one being configured — same reason the list editor auto-opens it.
    onStepAdded?.(stepUid);
    e.target.value = '';
  };

  return (
    <div className="perf-node perf-add-step-node">
      <select
        className="perf-add-step-select nodrag"
        onChange={handleAddStep}
        value=""
        data-testid={`perf-canvas-add-step-${flowUid}`}
      >
        <option value="">+ Add request</option>
        {requestItems.map((item) => (
          <option key={item.uid} value={item.uid}>
            {item.type === 'ws-request' ? '[WS] ' : ''}{item.name}
          </option>
        ))}
      </select>
      <Handle type="target" position={Position.Left} />
    </div>
  );
};

export default memo(AddStepNode);
