import React from 'react';
import { IconPlus, IconX } from '@tabler/icons';
import Button from 'ui/Button/index';
import StyledWrapper from './StyledWrapper';

const LOAD_MODELS = [
  { value: 'vus', label: 'Concurrent users (VUs)' },
  { value: 'arrival-rate', label: 'Request rate (per second)' }
];

const STAGE_MODES = [
  { value: 'auto', label: 'Ramp up, hold, ramp down' },
  { value: 'custom', label: 'Custom stages' }
];

const MODEL_HINT = {
  'vus': 'Holds N users online. Throughput drifts as the target slows down.',
  'arrival-rate': 'Holds N requests/second regardless of latency — use this for capacity questions.'
};

/**
 * The shape of the load over time: what is held constant (users vs request rate) and how it
 * changes across the run. Custom stages are what make spike and step profiles expressible —
 * the ramp/hold/ramp shape can only describe a single plateau.
 */
const LoadProfileEditor = ({ config, disabled, idPrefix, onChange }) => {
  const isArrivalRate = config.loadModel === 'arrival-rate';
  const isCustom = config.stageMode === 'custom';
  const targetLabel = isArrivalRate ? 'req/s' : 'VUs';
  const stages = config.customStages || [];

  const updateStage = (index, patch) =>
    onChange({ customStages: stages.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)) });

  const lastStage = stages[stages.length - 1];

  return (
    <StyledWrapper className="flex flex-col gap-2">
      <span className="load-profile-title">Load Profile</span>

      <div className="flex items-end gap-4 flex-wrap">
        <div className="flex flex-col gap-1">
          <label className="load-profile-label" htmlFor={`${idPrefix}-load-model`}>
            Hold constant
          </label>
          <select
            id={`${idPrefix}-load-model`}
            className="load-profile-select"
            value={config.loadModel}
            disabled={disabled}
            onChange={(e) => onChange({ loadModel: e.target.value })}
            data-testid="perf-load-model"
          >
            {LOAD_MODELS.map((model) => (
              <option key={model.value} value={model.value}>
                {model.label}
              </option>
            ))}
          </select>
        </div>

        {isArrivalRate && (
          <div className="flex flex-col gap-1">
            <label className="load-profile-label" htmlFor={`${idPrefix}-target-rate`}>
              Target rate (req/s)
            </label>
            <input
              id={`${idPrefix}-target-rate`}
              type="number"
              min="1"
              className="load-profile-input"
              value={config.targetRate}
              disabled={disabled}
              onChange={(e) => onChange({ targetRate: Number(e.target.value) })}
              data-testid="perf-target-rate"
            />
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label className="load-profile-label" htmlFor={`${idPrefix}-stage-mode`}>
            Shape
          </label>
          <select
            id={`${idPrefix}-stage-mode`}
            className="load-profile-select"
            value={config.stageMode}
            disabled={disabled}
            onChange={(e) => onChange({ stageMode: e.target.value })}
            data-testid="perf-stage-mode"
          >
            {STAGE_MODES.map((mode) => (
              <option key={mode.value} value={mode.value}>
                {mode.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p className="load-profile-hint">{MODEL_HINT[config.loadModel]}</p>

      {isCustom && (
        <div className="flex flex-col gap-2" data-testid="perf-custom-stages">
          {stages.map((stage, index) => (
            <div key={index} className="load-profile-stage-row">
              <span className="load-profile-label">over</span>
              <input
                type="number"
                min="1"
                className="load-profile-input"
                value={stage.durationSeconds}
                disabled={disabled}
                onChange={(e) => updateStage(index, { durationSeconds: Number(e.target.value) })}
                data-testid={`perf-stage-duration-${index}`}
              />
              <span className="load-profile-label">s, reach</span>
              <input
                type="number"
                min="0"
                className="load-profile-input"
                value={stage.target}
                disabled={disabled}
                onChange={(e) => updateStage(index, { target: Number(e.target.value) })}
                data-testid={`perf-stage-target-${index}`}
              />
              <span className="load-profile-label">{targetLabel}</span>
              {!disabled && (
                <IconX
                  size={14}
                  className="remove-icon-button"
                  onClick={() => onChange({ customStages: stages.filter((_, i) => i !== index) })}
                />
              )}
            </div>
          ))}
          {!disabled && (
            <Button
              color="secondary"
              size="sm"
              icon={<IconPlus size={14} />}
              onClick={() =>
                onChange({
                  customStages: [...stages, { durationSeconds: 30, target: lastStage ? lastStage.target : 10 }]
                })}
              data-testid="perf-add-stage"
            >
              Add Stage
            </Button>
          )}
          <p className="load-profile-hint">
            Each stage ramps to its target over its duration. A spike is a short stage at a high
            target between two low ones; end at 0 to drain.
          </p>
        </div>
      )}
    </StyledWrapper>
  );
};

export default LoadProfileEditor;
