import React, { useMemo } from 'react';
import { useDispatch } from 'react-redux';
import { IconX } from '@tabler/icons';
import { flattenItems } from 'utils/collections/index';
import { uuid } from 'utils/common';
import { getRelativePathWithinBasePath } from 'utils/common/path';
import {
  addSetupStep,
  removeSetupStep,
  addSetupExtractVar,
  removeSetupExtractVar
} from 'providers/ReduxStore/slices/perfTestFlows';
import ExtractVarEditor from 'components/PerfTestFlows/ExtractVarEditor';
import StyledWrapper from './StyledWrapper';

/**
 * The requests that run once before the load starts, and the values they hand to every flow.
 *
 * Without this a credential is resolved when the script is generated and frozen there: fine for a
 * short run, wrong for a long one, because the token expires partway through and the remainder of
 * the run reads as the target rejecting everything. A login here is performed *by* the test, so it is
 * as fresh as the run — and the token stops needing to live in an environment file at all.
 *
 * Deliberately without weights or limits: these requests are scaffolding, and k6 tags them so both
 * hosts keep them out of the run's measurements.
 */
const SetupEditor = ({ itemUid, collection, setup, disabled }) => {
  const dispatch = useDispatch();
  const steps = setup?.steps || [];

  const requestItems = useMemo(
    () => flattenItems(collection.items).filter((item) => item.type === 'http-request' || item.type === 'ws-request'),
    [collection.items]
  );

  const handleAddStep = (e) => {
    const stepItemUid = e.target.value;
    if (!stepItemUid) return;
    const requestItem = requestItems.find((i) => i.uid === stepItemUid);
    dispatch(addSetupStep({
      itemUid,
      uid: uuid(),
      stepItemUid,
      itemName: requestItem.name,
      itemPathname: getRelativePathWithinBasePath(collection.pathname, requestItem.pathname, true),
      itemType: requestItem.type
    }));
    e.target.value = '';
  };

  if (disabled && !steps.length) return null;

  return (
    <StyledWrapper className="flex flex-col">
      {steps.length === 0 && !disabled && (
        <p className="setup-empty">
          Run a request once before the load starts — a login, say — and capture what it returns. Every
          flow can then use those values, and they are obtained fresh on each run rather than saved.
        </p>
      )}

      {steps.length > 0 && (
        <ol className="setup-steps">
          {steps.map((step, index) => (
            <li key={step.uid} className="step-row flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="step-name">
                  <span className="step-index">{index + 1}.</span> {step.itemName}
                </span>
                {step.itemType === 'ws-request' && <span className="step-ws-tag">WS</span>}
                {!disabled && (
                  <IconX
                    size={12}
                    className="remove-icon-button"
                    onClick={() => dispatch(removeSetupStep({ itemUid, stepUid: step.uid }))}
                    data-testid={`setup-step-remove-${step.uid}`}
                  />
                )}
              </div>
              <div className="pl-6">
                <ExtractVarEditor
                  step={step}
                  disabled={disabled}
                  addLabel="+ Capture value → use as {{variable}} in every flow"
                  onAdd={({ name, source, path }) =>
                    dispatch(addSetupExtractVar({ itemUid, stepUid: step.uid, name, source, path }))}
                  onRemove={(name) => dispatch(removeSetupExtractVar({ itemUid, stepUid: step.uid, name }))}
                />
              </div>
            </li>
          ))}
        </ol>
      )}

      {!disabled && (
        <select className="setup-add-select" onChange={handleAddStep} value="" data-testid="setup-add-step">
          <option value="">+ Add a request to run once before the load</option>
          {requestItems.map((requestItem) => (
            <option key={requestItem.uid} value={requestItem.uid}>
              {requestItem.name}
            </option>
          ))}
        </select>
      )}
    </StyledWrapper>
  );
};

export default SetupEditor;
