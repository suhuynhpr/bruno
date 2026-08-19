import React from 'react';
import Button from 'ui/Button/index';
import StyledWrapper from './StyledWrapper';

const ROW_MODES = [
  { value: 'sequential', label: 'Sequential — walk the pool, offset per VU' },
  { value: 'unique-per-vu', label: 'Unique per VU — each VU keeps one row' },
  { value: 'random', label: 'Random — draw a row per iteration' }
];

/**
 * Picks the row pool a perf test draws from, so every VU sends different data instead of
 * replaying one identical request. Columns become `{{name}}` tokens usable anywhere in the
 * requests under test.
 */
const DataFilePicker = ({ dataFile, dataFileInfo, dataFileError, disabled, onPathChange, onModeChange, onLoad }) => (
  <StyledWrapper className="flex flex-col gap-2">
    <span className="data-file-label">Data File (optional)</span>

    <div className="flex items-center gap-2">
      <input
        className="data-file-input"
        placeholder="./users.csv or /path/to/users.csv"
        value={dataFile.path}
        disabled={disabled}
        onChange={(e) => onPathChange(e.target.value)}
        data-testid="perf-data-file-input"
      />
      <select
        className="data-file-mode"
        value={dataFile.mode}
        disabled={disabled}
        onChange={(e) => onModeChange(e.target.value)}
        data-testid="perf-data-file-mode"
      >
        {ROW_MODES.map((mode) => (
          <option key={mode.value} value={mode.value}>
            {mode.label}
          </option>
        ))}
      </select>
      <Button disabled={disabled || !dataFile.path.trim()} onClick={onLoad} data-testid="perf-data-file-load">
        Load
      </Button>
    </div>

    {dataFileError && (
      <p className="data-file-error" data-testid="perf-data-file-error">
        {dataFileError}
      </p>
    )}

    {dataFileInfo && (
      <div className="flex flex-wrap items-center gap-2" data-testid="perf-data-file-columns">
        <span className="data-file-hint">{dataFileInfo.rowCount} rows — use in any request as:</span>
        {dataFileInfo.columns.map((column) => (
          <span key={column} className="data-file-column">{`{{${column}}}`}</span>
        ))}
      </div>
    )}

    <p className="data-file-hint">
      A .csv (with a header row) or .json array of objects. Each virtual user draws its own row, so
      a login test hits different accounts and a read test hits different records instead of every
      user replaying one identical request. Re-read from disk on every Run. A relative path resolves
      against the collection, so it travels with a committed test; an absolute one is machine-specific.
    </p>
  </StyledWrapper>
);

export default DataFilePicker;
