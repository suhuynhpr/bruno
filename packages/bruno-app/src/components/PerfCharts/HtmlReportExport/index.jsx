import React from 'react';
import { IconFileDownload } from '@tabler/icons';
import Button from 'ui/Button/index';
import StyledWrapper from './StyledWrapper';

/**
 * k6's own dashboard, exported as one self-contained HTML file.
 *
 * The panel is the only place this run's numbers exist, and nothing here can be handed to someone who
 * does not have Bruno open. k6 can write a shareable report of the same run for the cost of one output
 * flag, so this is a switch rather than a reporting layer of our own.
 *
 * It has to be set before the run because k6 writes the report as the test executes — there is no way
 * to produce one afterwards from the metrics already collected. The switch and the resulting button
 * therefore live together, so a reader who wants a report can see both why there isn't one yet and
 * where it will appear.
 */
const HtmlReportExport = ({ enabled, reportPath, disabled, idPrefix, onToggle, onSave }) => (
  <StyledWrapper className="flex flex-col gap-2">
    <label className="report-toggle" htmlFor={`${idPrefix}-html-report`}>
      <input
        id={`${idPrefix}-html-report`}
        type="checkbox"
        checked={enabled}
        disabled={disabled}
        onChange={(e) => onToggle(e.target.checked)}
        data-testid="perf-html-report-toggle"
      />
      Produce a shareable HTML report
    </label>

    {reportPath ? (
      <Button
        color="secondary"
        icon={<IconFileDownload size={16} />}
        onClick={onSave}
        data-testid="perf-html-report-save-button"
      >
        Save HTML report
      </Button>
    ) : (
      <p className="report-hint">
        {enabled
          ? 'k6 writes the report while the test runs; it will be offered here once the run finishes.'
          : 'Turn this on before running to get a single HTML file of the run that opens in any browser.'}
      </p>
    )}
  </StyledWrapper>
);

export default HtmlReportExport;
