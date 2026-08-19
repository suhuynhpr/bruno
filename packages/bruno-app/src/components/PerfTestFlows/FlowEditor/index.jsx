import React, { useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import { IconX, IconChevronRight, IconChevronDown, IconAdjustmentsHorizontal } from '@tabler/icons';
import { flattenItems } from 'utils/collections/index';
import { uuid } from 'utils/common';
import { getRelativePathWithinBasePath } from 'utils/common/path';
import {
  renameFlow,
  setFlowWeight,
  addStep,
  removeStep,
  removeFlow
} from 'providers/ReduxStore/slices/perfTestFlows';
import StepConfigSections from '../StepConfigSections';
import StepBodyEditor from '../StepBodyEditor';
import StyledWrapper from './StyledWrapper';

const FlowEditor = ({ itemUid, collection, flow, disabled }) => {
  const dispatch = useDispatch();
  // Kept on the component rather than on the flow: `savePerfTestFlowsConfig` writes the whole flow
  // object to the .perf-flow.json, so a collapsed field here would end up committed as test data.
  const [isCollapsed, setIsCollapsed] = useState(false);
  // One step's configuration open at a time. The capture/assertion/limit editors repeated on every
  // step made a five-step flow read as a wall of controls; behind a per-node panel, the flow reads
  // as its pipeline and the node being worked on carries the detail.
  const [openStepUid, setOpenStepUid] = useState(null);

  const requestItems = useMemo(
    () => flattenItems(collection.items).filter((item) => item.type === 'http-request' || item.type === 'ws-request'),
    [collection.items]
  );

  const handleAddStep = (e) => {
    const stepItemUid = e.target.value;
    if (!stepItemUid) return;
    const requestItem = requestItems.find((i) => i.uid === stepItemUid);
    const stepUid = uuid();
    dispatch(addStep({
      itemUid,
      flowUid: flow.uid,
      uid: stepUid,
      stepItemUid,
      itemName: requestItem.name,
      itemPathname: getRelativePathWithinBasePath(collection.pathname, requestItem.pathname, true),
      itemType: requestItem.type
    }));
    // A just-added step is the one being configured — opening it saves the click and shows what a
    // step can carry, which is otherwise only discoverable by opening the panel.
    setOpenStepUid(stepUid);
    e.target.value = '';
  };

  return (
    <StyledWrapper data-testid={`flow-editor-${flow.uid}`}>
      <div className="flow-editor-head">
        <button
          type="button"
          className="flow-collapse-toggle"
          onClick={() => setIsCollapsed(!isCollapsed)}
          aria-expanded={!isCollapsed}
          aria-label={isCollapsed ? `Expand ${flow.name}` : `Collapse ${flow.name}`}
          data-testid={`flow-collapse-${flow.uid}`}
        >
          {isCollapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
        </button>
        <input
          className="flow-name-input"
          value={flow.name}
          disabled={disabled}
          onChange={(e) => dispatch(renameFlow({ itemUid, flowUid: flow.uid, name: e.target.value }))}
          data-testid={`flow-name-${flow.uid}`}
        />
        <input
          type="number"
          min="0"
          max="100"
          className="flow-weight-input"
          value={flow.weightPercent}
          disabled={disabled}
          onChange={(e) => dispatch(setFlowWeight({ itemUid, flowUid: flow.uid, weightPercent: Number(e.target.value) || 0 }))}
          data-testid={`flow-weight-${flow.uid}`}
        />
        <span className="flow-weight-suffix">% of traffic</span>
        {/* Folded, the row would otherwise say nothing about what it holds. */}
        {isCollapsed && (
          <span className="flow-step-count">
            {flow.steps.length} {flow.steps.length === 1 ? 'step' : 'steps'}
          </span>
        )}
        {!disabled && (
          <IconX
            size={14}
            className="remove-icon-button"
            onClick={() => dispatch(removeFlow({ itemUid, flowUid: flow.uid }))}
            data-testid={`flow-remove-${flow.uid}`}
          />
        )}
      </div>

      <div className="flow-weight-bar">
        <div className="flow-weight-bar-fill" style={{ width: `${Math.min(flow.weightPercent, 100)}%` }} />
      </div>

      {!isCollapsed && (
        <ol className="flow-steps">
          {flow.steps.map((step, index) => {
            const captureCount = step.extractVars?.length || 0;
            const assertionCount = step.assertions?.length || 0;
            const hasOwnLimits
              = Number.isFinite(step.thresholds?.p95Ms) || Number.isFinite(step.thresholds?.maxErrorRate);
            const isOpen = openStepUid === step.uid;

            return (
              <li key={step.uid} className="step-node flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  {/* Index and name stay inside one element so the row's text reads as "1. Name" —
                      splitting them drops the separating space from the DOM. */}
                  <span className="step-name">
                    <span className="step-index">{index + 1}.</span> {step.itemName}
                  </span>
                  {step.itemType === 'ws-request' && <span className="step-ws-tag">WS</span>}
                  {/* What the node carries, readable without opening it — the panel is for editing. */}
                  {captureCount > 0 && (
                    <span className="step-badge">{captureCount} {captureCount === 1 ? 'capture' : 'captures'}</span>
                  )}
                  {assertionCount > 0 && (
                    <span className="step-badge">{assertionCount} {assertionCount === 1 ? 'assertion' : 'assertions'}</span>
                  )}
                  {hasOwnLimits && <span className="step-badge">own limits</span>}
                  <button
                    type="button"
                    className="step-configure ml-auto"
                    onClick={() => setOpenStepUid(isOpen ? null : step.uid)}
                    aria-expanded={isOpen}
                    data-testid={`step-configure-${step.uid}`}
                  >
                    <IconAdjustmentsHorizontal size={12} />
                    Configure
                    {isOpen ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
                  </button>
                  {!disabled && (
                    <IconX
                      size={12}
                      className="remove-icon-button"
                      onClick={() => dispatch(removeStep({ itemUid, flowUid: flow.uid, stepUid: step.uid }))}
                      data-testid={`step-remove-${step.uid}`}
                    />
                  )}
                </div>
                <div className="pl-6 flex flex-col gap-1">
                  <StepBodyEditor collection={collection} step={step} disabled={disabled} />
                </div>
                {isOpen && (
                  <div className="step-config pl-6" data-testid={`step-config-${step.uid}`}>
                    <StepConfigSections itemUid={itemUid} flowUid={flow.uid} step={step} disabled={disabled} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {!isCollapsed && !disabled && (
        <select className="step-add-select" onChange={handleAddStep} value="" data-testid={`flow-add-step-${flow.uid}`}>
          <option value="">+ Add request to flow</option>
          {requestItems.map((item) => (
            <option key={item.uid} value={item.uid}>
              {item.type === 'ws-request' ? '[WS] ' : ''}{item.name}
            </option>
          ))}
        </select>
      )}
    </StyledWrapper>
  );
};

export default FlowEditor;
