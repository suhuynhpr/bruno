import React, { useState } from 'react';
import get from 'lodash/get';
import { useDispatch, useSelector } from 'react-redux';
import { IconChevronRight, IconChevronDown, IconDeviceFloppy } from '@tabler/icons';
import CodeEditor from 'components/CodeEditor';
import { useTheme } from 'providers/Theme';
import { updateRequestBody } from 'providers/ReduxStore/slices/collections';
import { saveRequest } from 'providers/ReduxStore/slices/collections/actions';
import { findStepItem } from 'utils/perfTest/findStepItem';
import StyledWrapper from './StyledWrapper';

const EDITABLE_BODY_MODES = {
  json: 'application/ld+json',
  text: 'application/text',
  xml: 'application/xml',
  sparql: 'application/sparql-query'
};

/** How much of the payload fits on the collapsed row before it stops being a glance. */
const BODY_PREVIEW_CHARS = 80;

/**
 * The payload flattened onto one line for the collapsed row, so "what does this step send" is
 * answerable without expanding anything — the question every reader of a flow starts with.
 */
const bodyPreviewOf = (content) => {
  const collapsed = String(content || '').replace(/\s+/g, ' ').trim();
  if (!collapsed) return null;
  return collapsed.length > BODY_PREVIEW_CHARS ? `${collapsed.slice(0, BODY_PREVIEW_CHARS)}…` : collapsed;
};

/**
 * The payload a step sends, editable in place.
 *
 * The body belongs to the collection request, not to the step — a step only references a request —
 * so edits are written back to that request's own file. Reviewing a flow otherwise means opening a
 * tab per step to see what each one actually posts, which for a flow of a dozen steps is the whole
 * reason the payloads go unread.
 */
const StepBodyEditor = ({ collection, step, disabled }) => {
  const dispatch = useDispatch();
  const { displayedTheme } = useTheme();
  const preferences = useSelector((state) => state.app.preferences);
  const [isOpen, setIsOpen] = useState(false);

  const item = findStepItem(collection, step);
  if (!item) return null;

  const source = item.draft ? item.draft : item;
  const bodyMode = get(source, 'request.body.mode');
  const mode = EDITABLE_BODY_MODES[bodyMode];
  const hasUnsavedEdits = Boolean(item.draft);
  const bodyContent = mode ? get(source, `request.body.${bodyMode}`) || '' : '';
  const bodyPreview = mode ? bodyPreviewOf(bodyContent) : null;

  const handleEdit = (value) => {
    dispatch(updateRequestBody({ collectionUid: collection.uid, itemUid: item.uid, content: value }));
  };

  const handleSave = () => {
    dispatch(saveRequest(item.uid, collection.uid, true));
  };

  return (
    <StyledWrapper>
      <button type="button" className="step-body-toggle" onClick={() => setIsOpen(!isOpen)} data-testid={`step-body-toggle-${step.uid}`}>
        {isOpen ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
        <span className="step-body-method">{get(source, 'request.method', '')}</span>
        <span className="step-body-mode">{mode ? bodyMode : bodyMode === 'none' ? 'no body' : bodyMode}</span>
        {/* The collapsed row answers "what does this step send" by itself; without the preview,
            reading a flow's payloads means expanding every step one by one. */}
        {mode && (
          bodyPreview
            ? <span className="step-body-preview" data-testid={`step-body-preview-${step.uid}`}>{bodyPreview}</span>
            : <span className="step-body-preview is-empty" data-testid={`step-body-preview-${step.uid}`}>empty body</span>
        )}
        {hasUnsavedEdits && <span className="step-body-dirty" title="Unsaved changes">●</span>}
      </button>

      {isOpen && (
        <div className="step-body-panel">
          <div className="step-body-url" title={get(source, 'request.url', '')}>
            {get(source, 'request.url', '')}
          </div>

          {mode ? (
            <>
              <div className="step-body-label">Request body — sent on every iteration of this step</div>
              {/* An empty editor with no note reads as "something is missing here"; the note says the
                  emptiness is itself what will be sent. */}
              {!bodyContent.trim() && (
                <p className="step-body-hint" data-testid={`step-body-empty-note-${step.uid}`}>
                  This request has no body yet — the test will POST with an empty body. Type below to add one.
                </p>
              )}
              <div className="step-body-editor">
                <CodeEditor
                  collection={collection}
                  item={item}
                  theme={displayedTheme}
                  font={get(preferences, 'font.codeFont', 'default')}
                  fontSize={get(preferences, 'font.codeFontSize')}
                  value={bodyContent}
                  onEdit={handleEdit}
                  onSave={handleSave}
                  mode={mode}
                  enableVariableHighlighting={true}
                  showHintsFor={['variables']}
                />
              </div>
              <div className="step-body-actions">
                <span className="step-body-hint">
                  Editing here edits the request itself — Save writes to {item.filename}.
                </span>
                <button
                  type="button"
                  className="step-body-save"
                  onClick={handleSave}
                  disabled={disabled || !hasUnsavedEdits}
                  data-testid={`step-body-save-${step.uid}`}
                >
                  <IconDeviceFloppy size={12} />
                  Save
                </button>
              </div>
            </>
          ) : (
            <p className="step-body-hint">
              {bodyMode === 'multipartForm' || bodyMode === 'formUrlEncoded' || bodyMode === 'file'
                ? `This request uses a ${bodyMode} body — edit it on the request's own tab.`
                : 'This request sends no body.'}
            </p>
          )}
        </div>
      )}
    </StyledWrapper>
  );
};

export default StepBodyEditor;
