import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AssertionResults from './index';

jest.mock('./StyledWrapper', () => ({ children, ...props }) => <div {...props}>{children}</div>);
jest.mock('./FailureModal/StyledWrapper', () => ({ children, ...props }) => <div {...props}>{children}</div>);
// The real Modal reads theme.modal.* and needs a ThemeProvider; what is under test is whether the row
// opens the failures, not the modal's chrome.
jest.mock('components/Modal/index', () => ({ title, children, handleCancel }) => (
  <div role="dialog">
    <span>{title}</span>
    <button type="button" onClick={handleCancel}>Close</button>
    {children}
  </div>
));

const check = (overrides = {}) => ({
  endpoint: 'running / status',
  check: 'success is \'true\'',
  passed: 993,
  failed: 3,
  passRate: 0.997,
  ...overrides
});

const failure = (overrides = {}) => ({
  name: 'running / status',
  failedChecks: ['success is \'true\''],
  method: 'POST',
  url: 'https://api.example.com/workflow/running/status',
  requestBody: '{"workflow_id":""}',
  status: 200,
  error: null,
  durationMs: 12.4,
  responseHeaders: { 'Content-Type': 'application/json' },
  responseBody: '{"success":false,"error":"workflow_id - String should have at least 1 character"}',
  ...overrides
});

describe('AssertionResults', () => {
  it('stays out of the way before a run evaluated anything', () => {
    render(<AssertionResults checks={[]} />);

    expect(screen.queryByTestId('perf-assertion-results')).not.toBeInTheDocument();
  });

  it('reports a pass rate rather than a verdict', () => {
    render(<AssertionResults checks={[check()]} />);

    const row = screen.getByTestId('perf-assertion-row-success is \'true\'');
    expect(row).toHaveTextContent('993');
    expect(row).toHaveTextContent('99.70%');
  });

  // The per-VU budget can be spent before a rarely-failing endpoint gets its turn, so a count can be
  // non-zero with nothing recorded behind it — and a control that opens an empty modal is a dead end.
  it('leaves the count plain when no failing response was recorded', () => {
    render(<AssertionResults checks={[check()]} />);

    expect(screen.queryByTestId('perf-assertion-failures-running / status')).not.toBeInTheDocument();
  });

  it('offers the failures where one was recorded', () => {
    render(<AssertionResults checks={[check()]} failuresByEndpoint={{ 'running / status': [failure()] }} />);

    expect(screen.getByTestId('perf-assertion-failures-running / status')).toHaveTextContent('3');
  });

  /**
   * The whole point: a 200 carrying an error body reports as a clean pass on every latency and
   * error-rate reading, and k6's check metric carries no payload — so this is the only place the message
   * naming the real problem exists.
   */
  it('shows what the endpoint actually returned when the assertion failed', async () => {
    render(<AssertionResults checks={[check()]} failuresByEndpoint={{ 'running / status': [failure()] }} />);

    await userEvent.click(screen.getByTestId('perf-assertion-failures-running / status'));

    expect(screen.getByTestId('perf-failure-response-body')).toHaveTextContent('String should have at least 1 character');
    expect(screen.getByTestId('perf-failure-request-body')).toHaveTextContent('workflow_id');
  });

  // A step asserting three things reports one boolean through k6, so which of them broke has to be
  // recovered when the failure is recorded — otherwise the reader is left guessing.
  it('names the assertions that failed, not merely that one did', async () => {
    render(
      <AssertionResults
        checks={[check()]}
        failuresByEndpoint={{ 'running / status': [failure({ failedChecks: ['success is \'true\'', 'under 800 ms'] })] }}
      />
    );

    await userEvent.click(screen.getByTestId('perf-assertion-failures-running / status'));

    const checks = screen.getByTestId('perf-failure-checks');
    expect(checks).toHaveTextContent('success is \'true\'');
    expect(checks).toHaveTextContent('under 800 ms');
  });

  // k6 reports a request that got no response with status 0 and the reason in `error`, so for a
  // connection reset this line is the entire diagnosis.
  it('shows the transport error for a request that never got a response', async () => {
    render(
      <AssertionResults
        checks={[check()]}
        failuresByEndpoint={{
          'running / status': [failure({ status: 0, error: 'dial: connection refused', responseBody: null, responseHeaders: {} })]
        }}
      />
    );

    await userEvent.click(screen.getByTestId('perf-assertion-failures-running / status'));

    expect(screen.getByTestId('perf-failure-error')).toHaveTextContent('connection refused');
    expect(screen.getByText(/never reached the server/)).toBeInTheDocument();
  });

  it('lets the reader move between the recorded failures', async () => {
    render(
      <AssertionResults
        checks={[check()]}
        failuresByEndpoint={{
          'running / status': [
            failure(),
            failure({ status: 500, responseBody: '{"detail":"upstream timeout"}', failedChecks: ['a response arrived and was not a 5xx'] })
          ]
        }}
      />
    );

    await userEvent.click(screen.getByTestId('perf-assertion-failures-running / status'));
    await userEvent.click(screen.getByTestId('perf-failure-tab-1'));

    expect(screen.getByTestId('perf-failure-response-body')).toHaveTextContent('upstream timeout');
  });

  it('closes again without leaving the row unusable', async () => {
    render(<AssertionResults checks={[check()]} failuresByEndpoint={{ 'running / status': [failure()] }} />);

    await userEvent.click(screen.getByTestId('perf-assertion-failures-running / status'));
    expect(screen.getByTestId('perf-failure-modal')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /close/i }));

    expect(screen.queryByTestId('perf-failure-modal')).not.toBeInTheDocument();
  });
});
