import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HtmlReportExport from './index';

jest.mock('./StyledWrapper', () => ({ children, ...props }) => <div {...props}>{children}</div>);
jest.mock('ui/Button/index', () => ({ children, icon, ...props }) => <button type="button" {...props}>{children}</button>);

const renderIt = (props) => render(<HtmlReportExport idPrefix="test" onToggle={() => {}} onSave={() => {}} {...props} />);

describe('HtmlReportExport', () => {
  // k6 writes the report while the test executes, so there is nothing to offer before a run — saying
  // what the switch is for beats a disabled button with no explanation.
  it('explains what the switch buys before anything has run', () => {
    renderIt({ enabled: false, reportPath: null });

    expect(screen.getByTestId('perf-html-report-toggle')).not.toBeChecked();
    expect(screen.getByText(/single HTML file of the run/)).toBeInTheDocument();
    expect(screen.queryByTestId('perf-html-report-save-button')).not.toBeInTheDocument();
  });

  it('says where the report will appear once it has been asked for', () => {
    renderIt({ enabled: true, reportPath: null });

    expect(screen.getByTestId('perf-html-report-toggle')).toBeChecked();
    expect(screen.getByText(/offered here once the run finishes/)).toBeInTheDocument();
  });

  it('offers the report once a run produced one', () => {
    renderIt({ enabled: true, reportPath: '/tmp/report.html' });

    expect(screen.getByTestId('perf-html-report-save-button')).toBeInTheDocument();
  });

  it('reports the switch being turned on', async () => {
    const onToggle = jest.fn();
    renderIt({ enabled: false, reportPath: null, onToggle });

    await userEvent.click(screen.getByTestId('perf-html-report-toggle'));

    expect(onToggle).toHaveBeenCalledWith(true);
  });

  // The switch only affects the next run, so changing it mid-run would misdescribe the run in progress.
  it('locks the switch while a run is in flight', () => {
    renderIt({ enabled: true, reportPath: null, disabled: true });

    expect(screen.getByTestId('perf-html-report-toggle')).toBeDisabled();
  });
});
