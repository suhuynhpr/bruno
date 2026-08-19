import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { IconCopy } from '@tabler/icons';
import { useTheme } from 'providers/Theme';
import CodeEditor from 'components/CodeEditor';
import Button from 'ui/Button/index';
import { CALL_SCRIPT_AI_PROMPT } from 'utils/webrtc/callScriptPrompt';
import {
  setCallScriptMode,
  setCallScriptCode,
  setCallScriptFilePath,
  importCallScriptFile
} from 'providers/ReduxStore/slices/webrtcLoadTest';
import StyledWrapper from './StyledWrapper';

const CallScriptEditor = ({ collection, itemUid, callScript, disabled }) => {
  const dispatch = useDispatch();
  const { displayedTheme } = useTheme();
  const [importError, setImportError] = useState(null);

  const handleImportFile = async () => {
    setImportError(null);
    try {
      await dispatch(importCallScriptFile(itemUid, callScript.filePath));
    } catch (error) {
      setImportError(error.message);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(CALL_SCRIPT_AI_PROMPT);
      toast.success('Prompt copied to clipboard');
    } catch (error) {
      toast.error('Failed to copy prompt');
    }
  };

  const handleFilePathChange = (e) => {
    const filePath = e.target.value;
    dispatch(setCallScriptFilePath({ itemUid, filePath }));
    dispatch(setCallScriptMode({ itemUid, mode: filePath.trim() ? 'file' : 'inline' }));
  };

  return (
    <StyledWrapper className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="call-script-file-label">Call Script</span>
        <Button
          color="secondary"
          size="sm"
          icon={<IconCopy size={14} />}
          onClick={handleCopyPrompt}
          data-testid="call-script-copy-prompt-button"
        >
          Copy AI Prompt
        </Button>
      </div>

      <div className="call-script-editor-container" data-testid="call-script-inline-editor">
        <CodeEditor
          collection={collection}
          docKey="webrtc-call-script"
          value={callScript.code}
          theme={displayedTheme}
          mode="javascript"
          enableBrunoVarInfo={false}
          readOnly={disabled}
          onEdit={(value) => dispatch(setCallScriptCode({ itemUid, code: value }))}
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="call-script-file-label">Or run from a file path instead</span>
        <div className="flex items-center gap-2">
          <input
            className="call-script-file-input"
            placeholder="/path/to/call-script.js"
            value={callScript.filePath}
            disabled={disabled}
            onChange={handleFilePathChange}
            data-testid="call-script-file-input"
          />
          <Button
            disabled={disabled || !callScript.filePath.trim()}
            onClick={handleImportFile}
            data-testid="call-script-import-button"
          >
            Import
          </Button>
        </div>
        {importError && (
          <p className="call-script-import-error" data-testid="call-script-import-error">{importError}</p>
        )}
        <p className="call-script-import-hint">
          Set a file path to run from that file each time (re-read fresh on every Run) — leave it
          empty to run the code above instead. "Import" only loads a read-only copy into the
          editor above so you can review what will actually execute.
        </p>
      </div>
    </StyledWrapper>
  );
};

export default CallScriptEditor;
