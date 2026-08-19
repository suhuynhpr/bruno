import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { IconX } from '@tabler/icons';
import { assertionCheckName, BODY_OPERATORS, KINDS_BY_STEP_KIND } from '@usebruno/perf';
import { addStepAssertion, removeStepAssertion } from 'providers/ReduxStore/slices/perfTestFlows';
import StyledWrapper from './StyledWrapper';

const KIND_LABEL = {
  status: 'Status is',
  body: 'Body',
  duration: 'Faster than'
};

const OPERATOR_LABEL = {
  equals: 'is',
  contains: 'contains',
  exists: 'exists'
};

const EMPTY_DRAFT = { kind: 'status', expected: '', path: '', operator: 'exists', value: '', maxMs: '' };

const draftToAssertion = (draft) => {
  if (draft.kind === 'status') {
    const expected = Number(draft.expected);
    return Number.isInteger(expected) ? { kind: 'status', expected } : null;
  }
  if (draft.kind === 'duration') {
    const maxMs = Number(draft.maxMs);
    return Number.isFinite(maxMs) && maxMs > 0 ? { kind: 'duration', maxMs } : null;
  }
  if (!draft.path.trim()) return null;
  if (draft.operator === 'exists') return { kind: 'body', path: draft.path.trim(), operator: 'exists' };
  return draft.value.trim()
    ? { kind: 'body', path: draft.path.trim(), operator: draft.operator, value: draft.value.trim() }
    : null;
};

/**
 * What this step's response has to say for the run to count as working.
 *
 * Latency and k6's own error rate together answer "was it fast" and "was it a 2xx", which is not the
 * same as "did it work" — a gateway answering `200 {"error":"rate limited"}` to every call satisfies
 * both and the run reads as a clean pass. These compile to k6 checks scoped to this endpoint, so a
 * failing assertion fails the run through the same mechanism a breached latency limit does.
 *
 * A WebSocket step is offered only the status assertion: k6's ws response carries a handshake status
 * but no body and no timings, so the other two have nothing to read.
 */
const StepAssertionsEditor = ({ itemUid, flowUid, step, disabled }) => {
  const dispatch = useDispatch();
  const assertions = step.assertions || [];
  const [draft, setDraft] = useState(null);

  const kinds = KINDS_BY_STEP_KIND[step.itemType === 'ws-request' ? 'ws' : 'http'];
  const pending = draft ? draftToAssertion(draft) : null;

  const update = (patch) => setDraft({ ...draft, ...patch });

  const handleAdd = () => {
    if (!pending) return;
    dispatch(addStepAssertion({ itemUid, flowUid, stepUid: step.uid, assertion: pending }));
    setDraft(null);
  };

  if (disabled && !assertions.length) return null;

  return (
    <StyledWrapper className="flex flex-col gap-1">
      {assertions.map((assertion, index) => (
        <div key={`${assertion.kind}-${index}`} className="flex items-center gap-2">
          <span className="assertion-chip" data-testid={`step-assertion-chip-${step.uid}-${index}`}>
            {assertionCheckName(assertion)}
          </span>
          {!disabled && (
            <IconX
              size={12}
              className="remove-icon-button"
              onClick={() => dispatch(removeStepAssertion({ itemUid, flowUid, stepUid: step.uid, index }))}
              data-testid={`step-assertion-remove-${step.uid}-${index}`}
            />
          )}
        </div>
      ))}

      {!disabled && !draft && (
        <button
          type="button"
          className="step-affordance"
          onClick={() => setDraft({ ...EMPTY_DRAFT, kind: kinds[0] })}
          title="Fail the run when this step's response doesn't match — e.g. status is 200, or body field success is 'true'. Catches a 200 that carries an error body."
          data-testid={`step-assertion-open-${step.uid}`}
        >
          + Add assertion (status / body field / duration)
        </button>
      )}

      {!disabled && draft && (
        <div className="flex items-center gap-2 flex-wrap">
          <select
            className="assertion-select"
            value={draft.kind}
            onChange={(e) => update({ kind: e.target.value })}
            data-testid={`step-assertion-kind-${step.uid}`}
          >
            {kinds.map((kind) => (
              <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>
            ))}
          </select>

          {draft.kind === 'status' && (
            <input
              type="number"
              className="assertion-input assertion-input-narrow"
              placeholder="200"
              value={draft.expected}
              onChange={(e) => update({ expected: e.target.value })}
              data-testid={`step-assertion-status-${step.uid}`}
            />
          )}

          {draft.kind === 'duration' && (
            <>
              <input
                type="number"
                min="1"
                className="assertion-input assertion-input-narrow"
                placeholder="800"
                value={draft.maxMs}
                onChange={(e) => update({ maxMs: e.target.value })}
                data-testid={`step-assertion-duration-${step.uid}`}
              />
              <span className="assertion-unit">ms</span>
            </>
          )}

          {draft.kind === 'body' && (
            <>
              <input
                className="assertion-input"
                placeholder="field path (e.g. success)"
                value={draft.path}
                onChange={(e) => update({ path: e.target.value })}
                data-testid={`step-assertion-path-${step.uid}`}
              />
              <select
                className="assertion-select"
                value={draft.operator}
                onChange={(e) => update({ operator: e.target.value })}
                data-testid={`step-assertion-operator-${step.uid}`}
              >
                {BODY_OPERATORS.map((operator) => (
                  <option key={operator} value={operator}>{OPERATOR_LABEL[operator]}</option>
                ))}
              </select>
              {draft.operator !== 'exists' && (
                <input
                  className="assertion-input"
                  placeholder="expected value (e.g. true)"
                  value={draft.value}
                  onChange={(e) => update({ value: e.target.value })}
                  data-testid={`step-assertion-value-${step.uid}`}
                />
              )}
            </>
          )}

          <button
            type="button"
            className="assertion-chip"
            disabled={!pending}
            onClick={handleAdd}
            data-testid={`step-assertion-add-${step.uid}`}
          >
            Add
          </button>
          <IconX
            size={12}
            className="remove-icon-button"
            onClick={() => setDraft(null)}
            data-testid={`step-assertion-cancel-${step.uid}`}
          />
        </div>
      )}
    </StyledWrapper>
  );
};

export default StepAssertionsEditor;
