import React, { useState } from 'react';
import { IconX } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

const SOURCES = [
  { value: 'body', label: 'body', placeholder: 'property path (e.g. data.access_token)' },
  { value: 'header', label: 'header', placeholder: 'header name (e.g. Location)' },
  { value: 'status', label: 'status', placeholder: null },
  { value: 'regex', label: 'regex', placeholder: 'pattern, 1st group wins (e.g. name="csrf" value="(\\w+)")' }
];

const DEFAULT_SOURCE = 'body';

/** How an extracted value reads back in the chip, mirroring what the generated script does. */
const describeExtractVar = ({ source = DEFAULT_SOURCE, path }) => {
  if (source === 'status') return 'response.status';
  if (source === 'header') return `response.headers[${path}]`;
  if (source === 'regex') return `response ~ /${path}/`;
  return `response.${path}`;
};

/**
 * Declares the values a step's response hands to later steps.
 *
 * Takes callbacks rather than dispatching itself because the same editor serves two owners: a flow's
 * steps, whose captures are local to that flow's iteration, and the setup phase, whose captures are
 * returned once and bound in every flow. Only the caller knows which.
 */
const ExtractVarEditor = ({ step, disabled, onAdd, onRemove, addLabel = '+ Capture value → use as {{variable}} in later steps' }) => {
  const [name, setName] = useState('');
  const [source, setSource] = useState(DEFAULT_SOURCE);
  const [path, setPath] = useState('');
  // Most steps never extract anything, and a flow can hold a dozen of them. Leaving the three
  // capture fields on every step turns the flow list into a wall of empty inputs, so they stay
  // behind an affordance and the declared vars — the part worth reading — show unconditionally.
  const [isAdding, setIsAdding] = useState(false);

  const activeSource = SOURCES.find((s) => s.value === source);
  const needsPath = activeSource.placeholder !== null;

  const handleAdd = () => {
    if (!name.trim() || (needsPath && !path.trim())) return;
    onAdd({ name: name.trim(), source, path: path.trim() });
    setName('');
    setPath('');
  };

  if (disabled && !step.extractVars.length) return null;

  return (
    <StyledWrapper className="flex flex-col gap-1">
      {step.extractVars.map((extractVar) => (
        <div key={extractVar.name} className="flex items-center gap-2">
          <span className="extract-var-chip">
            {'{{'}
            {extractVar.name}
            {'}}'} = {describeExtractVar(extractVar)}
          </span>
          {!disabled && (
            <IconX
              size={12}
              className="remove-icon-button"
              onClick={() => onRemove(extractVar.name)}
            />
          )}
        </div>
      ))}
      {!disabled && !isAdding && (
        <button
          type="button"
          className="step-affordance"
          onClick={() => setIsAdding(true)}
          title="Take a value from this step's response (a body field, header, or status) and reference it as {{name}} in the following steps."
          data-testid={`extract-var-open-${step.uid}`}
        >
          {addLabel}
        </button>
      )}

      {!disabled && isAdding && (
        <div className="flex items-center gap-2">
          <input
            className="extract-var-input"
            placeholder="variable name (e.g. access_token)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid={`extract-var-name-${step.uid}`}
          />
          <select
            className="extract-var-input"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            data-testid={`extract-var-source-${step.uid}`}
          >
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          {needsPath && (
            <input
              className="extract-var-input"
              placeholder={activeSource.placeholder}
              value={path}
              onChange={(e) => setPath(e.target.value)}
              data-testid={`extract-var-path-${step.uid}`}
            />
          )}
          <button type="button" className="extract-var-chip" onClick={handleAdd} data-testid={`extract-var-add-${step.uid}`}>
            Add
          </button>
          <IconX size={12} className="remove-icon-button" onClick={() => setIsAdding(false)} />
        </div>
      )}
    </StyledWrapper>
  );
};

export default ExtractVarEditor;
