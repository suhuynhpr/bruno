import React from 'react';
import StyledWrapper from './StyledWrapper';

/**
 * The pass/fail criteria for a run. k6 evaluates these itself and exits with a dedicated code
 * when one is breached, so the verdict comes from the load generator rather than being
 * recomputed from the sampled metrics the UI happens to have kept.
 */
const ThresholdEditor = ({ thresholds, disabled, idPrefix, onChange }) => (
  <StyledWrapper className="flex flex-col gap-1">
    <div className="flex items-end gap-4 flex-wrap">
      <div className="flex flex-col gap-1">
        <label className="threshold-label" htmlFor={`${idPrefix}-p95`}>
          Max p95 (ms)
        </label>
        <input
          id={`${idPrefix}-p95`}
          type="number"
          min="1"
          className="threshold-input"
          value={thresholds.p95Ms}
          disabled={disabled}
          onChange={(e) => onChange({ p95Ms: Number(e.target.value) })}
          data-testid="perf-threshold-p95"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label className="threshold-label" htmlFor={`${idPrefix}-error-rate`}>
          Max error rate (%)
        </label>
        <input
          id={`${idPrefix}-error-rate`}
          type="number"
          min="0"
          max="100"
          step="0.1"
          className="threshold-input"
          value={thresholds.maxErrorRate * 100}
          disabled={disabled}
          onChange={(e) => onChange({ maxErrorRate: Number(e.target.value) / 100 })}
          data-testid="perf-threshold-error-rate"
        />
      </div>
    </div>
    <p className="threshold-hint">The run fails if either is breached.</p>
  </StyledWrapper>
);

export default ThresholdEditor;
