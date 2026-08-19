import React from 'react';
import { useDispatch } from 'react-redux';
import { addExtractVar, removeExtractVar } from 'providers/ReduxStore/slices/perfTestFlows';
import ExtractVarEditor from '../ExtractVarEditor';
import StepAssertionsEditor from '../StepAssertionsEditor';
import StepThresholdEditor from '../StepThresholdEditor';
import StyledWrapper from './StyledWrapper';

/**
 * The three things a step can carry — captures, assertions, its own limits — as one panel.
 * Shared by the list editor and the canvas drawer so both surfaces configure a step identically.
 */
const StepConfigSections = ({ itemUid, flowUid, step, disabled }) => {
  const dispatch = useDispatch();

  return (
    <StyledWrapper className="flex flex-col gap-2">
      <section>
        <h5 className="step-config-heading">Capture — reuse this response in later steps</h5>
        <ExtractVarEditor
          step={step}
          disabled={disabled}
          onAdd={({ name, source, path }) =>
            dispatch(addExtractVar({ itemUid, flowUid, stepUid: step.uid, name, source, path }))}
          onRemove={(name) => dispatch(removeExtractVar({ itemUid, flowUid, stepUid: step.uid, name }))}
        />
      </section>
      <section>
        <h5 className="step-config-heading">Assertions — fail the run unless the response matches</h5>
        <StepAssertionsEditor itemUid={itemUid} flowUid={flowUid} step={step} disabled={disabled} />
      </section>
      <section>
        <h5 className="step-config-heading">Limits — this endpoint&apos;s own p95 / error bar</h5>
        <StepThresholdEditor itemUid={itemUid} flowUid={flowUid} step={step} disabled={disabled} />
      </section>
    </StyledWrapper>
  );
};

export default StepConfigSections;
