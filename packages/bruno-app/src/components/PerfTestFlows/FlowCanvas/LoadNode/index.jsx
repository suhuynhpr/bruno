import React, { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import { IconBolt } from '@tabler/icons';

/**
 * The canvas entry point: the load profile every flow's traffic originates from. One per canvas,
 * mirroring n8n's trigger node — the edges leaving it carry each flow's traffic share.
 */
const LoadNode = ({ data }) => {
  const { config, laneCount } = data;
  const profile
    = config?.loadModel === 'rate'
      ? `${config.targetRate} req/s target`
      : `${config?.vus ?? 0} VUs · ${config?.durationSeconds ?? 0}s`;

  return (
    <div className="perf-node perf-load-node" data-testid="perf-canvas-load-node">
      <div className="perf-node-title">
        <IconBolt size={13} />
        Load
      </div>
      <div className="perf-node-subline">{profile}</div>
      {config?.rampUpSeconds > 0 && config?.loadModel !== 'rate' && (
        <div className="perf-node-subline">ramp-up {config.rampUpSeconds}s</div>
      )}
      <div className="perf-node-subline">{laneCount} {laneCount === 1 ? 'flow' : 'flows'}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
};

export default memo(LoadNode);
