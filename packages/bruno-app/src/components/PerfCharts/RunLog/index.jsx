import React, { useState } from 'react';
import { IconChevronRight, IconChevronDown, IconCopy } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

// k6 prefixes its own diagnostics with a level; surfacing it lets an error stand out from the
// deprecation notices that otherwise dominate a healthy run's output.
const levelOf = (line) => {
  if (/level=(error|fatal)/.test(line) || /^k6 exited with code [^0]/.test(line)) return 'error';
  if (/level=warn/.test(line)) return 'warn';
  return 'info';
};

/**
 * What k6 itself said about the run.
 *
 * Metrics answer how the target behaved; they say nothing about the runner. A script that failed to
 * compile, an iteration that threw, a threshold k6 evaluated differently than expected — all of that
 * arrives on k6's stderr, which was previously read only to build a failure message and discarded
 * whenever the run exited cleanly.
 */
const RunLog = ({ lines = [] }) => {
  const [isOpen, setIsOpen] = useState(false);
  if (!lines.length) return null;

  const errorCount = lines.filter((line) => levelOf(line) === 'error').length;

  return (
    <StyledWrapper>
      <div className="run-log-head">
        <button
          type="button"
          className="run-log-toggle"
          onClick={() => setIsOpen(!isOpen)}
          aria-expanded={isOpen}
          data-testid="perf-run-log-toggle"
        >
          {isOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          k6 log
          <span className="run-log-count">{lines.length} lines</span>
          {errorCount > 0 && <span className="run-log-errors">{errorCount} error{errorCount > 1 ? 's' : ''}</span>}
        </button>
        {isOpen && (
          <button
            type="button"
            className="run-log-copy"
            onClick={() => navigator.clipboard.writeText(lines.join('\n'))}
            data-testid="perf-run-log-copy"
          >
            <IconCopy size={12} />
            Copy
          </button>
        )}
      </div>

      {isOpen && (
        <pre className="run-log-body" data-testid="perf-run-log-body">
          {lines.map((line, index) => (
            <span key={index} className={`run-log-line is-${levelOf(line)}`}>
              {line}
            </span>
          ))}
        </pre>
      )}
    </StyledWrapper>
  );
};

export default RunLog;
