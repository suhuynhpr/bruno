import React from 'react';
import { IconRun, IconX, IconDeviceFloppy } from '@tabler/icons';
import Button from 'ui/Button/index';
import StyledWrapper from './StyledWrapper';

const FIELDS = [
  { field: 'vus', label: 'Virtual users', unit: 'VU', min: 1, testId: 'perf-flows-vus-input' },
  { field: 'durationSeconds', label: 'Duration', unit: 's', min: 1, testId: 'perf-flows-duration-input' },
  { field: 'rampUpSeconds', label: 'Ramp-up', unit: 's', min: 0, testId: 'perf-flows-rampup-input' }
];

const SAVE_MESSAGE = {
  saved: { text: 'Config saved', className: 'commandbar-note', testId: 'perf-flows-save-success' },
  error: { text: 'Failed to save config', className: 'commandbar-note is-error', testId: 'perf-flows-save-error' }
};

/**
 * The run controls, held in one row at the top of the panel. The load numbers live here rather than
 * with the rest of the setup because they are the values a reader changes between two runs of the
 * same test, and they belong next to the button that starts it.
 */
const CommandBar = ({ config, isActive, isCancelling, statusText, saveState, onConfigChange, onRun, onCancel, onSave }) => {
  const saveMessage = SAVE_MESSAGE[saveState];

  return (
    <StyledWrapper>
      <div className="commandbar-fields">
        {FIELDS.map(({ field, label, unit, min, testId }) => (
          <label key={field} className="commandbar-field">
            <span className="commandbar-field-label">{label}</span>
            <span className="commandbar-field-control">
              <input
                type="number"
                min={min}
                value={config[field]}
                disabled={isActive}
                onChange={onConfigChange(field)}
                data-testid={testId}
              />
              <span className="commandbar-field-unit">{unit}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="commandbar-actions">
        {isActive ? (
          <Button
            color="danger"
            icon={<IconX size={16} />}
            onClick={onCancel}
            disabled={isCancelling}
            data-testid="perf-flows-stop-button"
          >
            Stop
          </Button>
        ) : (
          <Button color="primary" icon={<IconRun size={16} />} onClick={onRun} data-testid="perf-flows-run-button">
            Run
          </Button>
        )}
        <Button
          color="secondary"
          icon={<IconDeviceFloppy size={16} />}
          onClick={onSave}
          disabled={isActive || saveState === 'saving'}
          data-testid="perf-flows-save-config-button"
        >
          Save
        </Button>
      </div>

      <div className="commandbar-status">
        {statusText && (
          <span className={`commandbar-run-state${isActive ? ' is-live' : ''}`}>
            {isActive && <span className="commandbar-pulse" aria-hidden="true" />}
            {statusText}
          </span>
        )}
        {saveMessage && (
          <span className={saveMessage.className} data-testid={saveMessage.testId}>
            {saveMessage.text}
          </span>
        )}
      </div>
    </StyledWrapper>
  );
};

export default CommandBar;
