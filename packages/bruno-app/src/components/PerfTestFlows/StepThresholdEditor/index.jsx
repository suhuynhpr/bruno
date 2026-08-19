import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { IconX } from '@tabler/icons';
import { setStepThreshold } from 'providers/ReduxStore/slices/perfTestFlows';
import StyledWrapper from './StyledWrapper';

const describeLimits = ({ p95Ms, maxErrorRate }) => {
  const parts = [];
  if (Number.isFinite(p95Ms)) parts.push(`p95 < ${p95Ms} ms`);
  if (Number.isFinite(maxErrorRate)) parts.push(`errors < ${(maxErrorRate * 100).toFixed(2)}%`);
  return parts.join(' · ');
};

/**
 * This endpoint's own pass/fail limits.
 *
 * A run-wide p95 is an average of promises the service never made: a search that must answer in
 * 200 ms and a report that may take 2 s cannot share one bar, and under a single global limit the
 * fast endpoint's headroom hides the slow one's breach. k6 evaluates a limit scoped to this
 * endpoint's `name` tag, so the verdict stays k6's rather than being recomputed here.
 *
 * Both limits are optional and independent — an endpoint may bound its latency, its error rate,
 * either, or neither, and one that bounds neither is simply measured without being judged.
 */
const StepThresholdEditor = ({ itemUid, flowUid, step, disabled }) => {
  const dispatch = useDispatch();
  const limits = step.thresholds || {};
  const hasLimits = Number.isFinite(limits.p95Ms) || Number.isFinite(limits.maxErrorRate);
  // Most steps never carry their own limit; two more inputs on every step row would bury the flow.
  const [isEditing, setIsEditing] = useState(false);

  const update = (patch) => dispatch(setStepThreshold({ itemUid, flowUid, stepUid: step.uid, thresholds: patch }));

  // An emptied input reads as NaN, which the reducer treats as "clear this limit".
  const readNumber = (value) => (value.trim() === '' ? Number.NaN : Number(value));

  if (disabled && !hasLimits) return null;

  return (
    <StyledWrapper className="flex flex-col gap-1">
      {hasLimits && !isEditing && (
        <div className="flex items-center gap-2">
          <span className="step-threshold-chip" data-testid={`step-threshold-chip-${step.uid}`}>
            {describeLimits(limits)}
          </span>
          {!disabled && (
            <IconX
              size={12}
              className="remove-icon-button"
              onClick={() => update({ p95Ms: Number.NaN, maxErrorRate: Number.NaN })}
              data-testid={`step-threshold-clear-${step.uid}`}
            />
          )}
        </div>
      )}

      {!disabled && !isEditing && (
        <button
          type="button"
          className="step-affordance"
          onClick={() => setIsEditing(true)}
          title="Give this endpoint its own pass/fail limits (max p95 latency, max error %) instead of the run-wide ones. The run fails if this endpoint breaches them."
          data-testid={`step-threshold-open-${step.uid}`}
        >
          {hasLimits ? 'Edit limits (p95 / error %)' : '+ Set limits for this endpoint (p95 / error %)'}
        </button>
      )}

      {!disabled && isEditing && (
        <div className="flex items-end gap-2 flex-wrap">
          <label className="step-threshold-field">
            Max p95 (ms)
            <input
              type="number"
              min="1"
              className="step-threshold-input"
              value={Number.isFinite(limits.p95Ms) ? limits.p95Ms : ''}
              placeholder="none"
              onChange={(e) => update({ p95Ms: readNumber(e.target.value) })}
              data-testid={`step-threshold-p95-${step.uid}`}
            />
          </label>
          <label className="step-threshold-field">
            Max errors (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              className="step-threshold-input"
              value={Number.isFinite(limits.maxErrorRate) ? limits.maxErrorRate * 100 : ''}
              placeholder="none"
              onChange={(e) => {
                const percent = readNumber(e.target.value);
                update({ maxErrorRate: Number.isFinite(percent) ? percent / 100 : Number.NaN });
              }}
              data-testid={`step-threshold-error-rate-${step.uid}`}
            />
          </label>
          <button
            type="button"
            className="step-threshold-chip"
            onClick={() => setIsEditing(false)}
            data-testid={`step-threshold-done-${step.uid}`}
          >
            Done
          </button>
        </div>
      )}
    </StyledWrapper>
  );
};

export default StepThresholdEditor;
