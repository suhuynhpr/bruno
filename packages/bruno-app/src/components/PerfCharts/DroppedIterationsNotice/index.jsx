import React from 'react';
import { IconAlertTriangle } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

/**
 * Iterations k6 scheduled but could never start.
 *
 * This is the one result that invalidates the rest of the panel rather than describing it. Under a
 * target rate k6 allocates a pool of VUs to issue the requests; when the target answers more slowly
 * than that pool can cover, the iterations it cannot start are dropped and their requests are simply
 * never sent. Every number here is then measured against less load than was asked for — and because
 * the requests that *did* go out may all have been fast, the run can read as a clean pass at a
 * throughput it never actually reached.
 *
 * Deliberately not folded into the verdict: a dropping run is most misleading precisely when it
 * passed.
 */
const DroppedIterationsNotice = ({ droppedIterations }) => {
  if (!droppedIterations) return null;

  return (
    <StyledWrapper data-testid="perf-dropped-iterations">
      <IconAlertTriangle size={14} className="flex-shrink-0" />
      <span>
        k6 could not start {droppedIterations.toLocaleString()} scheduled iteration
        {droppedIterations === 1 ? '' : 's'}, so this run delivered less load than it was configured
        for — treat the throughput and latency below as a floor, not a measurement. Raise the
        concurrency available to the run, or lower the target rate to one the service can absorb.
      </span>
    </StyledWrapper>
  );
};

export default DroppedIterationsNotice;
