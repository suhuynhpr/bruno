import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EndpointResults from './index';

jest.mock('./StyledWrapper', () => ({ children, ...props }) => <div {...props}>{children}</div>);
jest.mock('./SampleModal/StyledWrapper', () => ({ children, ...props }) => <div {...props}>{children}</div>);
// The real Modal reads theme.modal.* and needs a ThemeProvider; what is under test here is whether the row
// opens the sample, not the modal's chrome.
jest.mock('components/Modal/index', () => ({ title, children, handleCancel }) => (
  <div role="dialog">
    <span>{title}</span>
    <button type="button" onClick={handleCancel}>Close</button>
    {children}
  </div>
));

const endpoint = (overrides = {}) => ({
  endpoint: 'report / chart / risk-distribution',
  summary: {
    requestCount: 13,
    minMs: 210.4,
    avgMs: 940.8,
    p50Ms: 880,
    p95Ms: 1859.2,
    p99Ms: 1912.6,
    maxMs: 1920.1,
    errorRate: 0
  },
  limits: {},
  p95Breached: false,
  errorBreached: false,
  breached: false,
  ...overrides
});

const cellsOf = (row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent);

describe('EndpointResults', () => {
  it('stays out of the way before a run touched anything', () => {
    render(<EndpointResults endpoints={[]} />);

    expect(screen.queryByTestId('perf-endpoint-results')).not.toBeInTheDocument();
  });

  // Fastest to slowest, so the row reads as a distribution: the gap between min and p99 is what says
  // whether an endpoint is consistently slow or only sometimes.
  it('reports the whole latency spread for an endpoint, in order', () => {
    render(<EndpointResults endpoints={[endpoint()]} />);

    expect(cellsOf(screen.getByTestId('perf-endpoint-row-report / chart / risk-distribution')))
      // The trailing empty cell is the sample column: no sample was recorded for this endpoint.
      .toEqual(['report / chart / risk-distribution', '13', '210', '941', '1859', '1913', '1920', '0.00%', '', 'none set']);
  });

  it('carries the unit once in the header rather than on every reading', () => {
    render(<EndpointResults endpoints={[endpoint()]} />);

    expect(screen.getByText('Min').textContent).toBe('Minms');
    expect(screen.getByTestId('perf-endpoint-row-report / chart / risk-distribution')).not.toHaveTextContent('210 ms');
  });

  // Only these two can carry a declared limit, so marking the others would suggest a bar nobody set.
  it('marks only the readings an endpoint can be held to', () => {
    render(
      <EndpointResults
        endpoints={[endpoint({ limits: { p95Ms: 500, maxErrorRate: 0 }, p95Breached: true, errorBreached: true, breached: true })]}
      />
    );

    const cells = Array.from(
      screen.getByTestId('perf-endpoint-row-report / chart / risk-distribution').querySelectorAll('td')
    );
    const over = cells.filter((cell) => cell.classList.contains('is-over')).map((cell) => cell.textContent);

    expect(over).toEqual(['1859', '0.00%']);
  });

  it('lists an endpoint nobody set a limit for, since it is still part of how the run behaved', () => {
    render(<EndpointResults endpoints={[endpoint()]} />);

    expect(screen.getByText('none set')).toBeInTheDocument();
  });
});

describe('EndpointResults — recorded sample', () => {
  const sample = {
    name: 'report / chart / risk-distribution',
    method: 'POST',
    url: 'https://api.example.com/report/chart/risk-distribution',
    requestBody: '{"from":"2026-08-01"}',
    status: 200,
    responseHeaders: { 'Content-Type': 'application/json' },
    responseBody: '{"error":"rate limited"}'
  };

  // The script records one sample per endpoint on its first iteration, so an endpoint whose first
  // iteration produced none has nothing to open — offering the control anyway would be a dead end.
  it('offers nothing for an endpoint with no recorded sample', () => {
    render(<EndpointResults endpoints={[endpoint()]} />);

    expect(screen.queryByTestId('perf-endpoint-sample-report / chart / risk-distribution')).not.toBeInTheDocument();
  });

  it('offers the sample where one was recorded', () => {
    render(<EndpointResults endpoints={[endpoint()]} samplesByEndpoint={{ [sample.name]: sample }} />);

    expect(screen.getByTestId('perf-endpoint-sample-report / chart / risk-distribution')).toBeInTheDocument();
  });

  // The whole point: a 200 carrying an error body is a run that reads as a clean pass, and this is the only
  // place the payload exists at all — k6's metric stream carries none.
  it('shows what the endpoint actually sent and returned', async () => {
    render(<EndpointResults endpoints={[endpoint()]} samplesByEndpoint={{ [sample.name]: sample }} />);

    await userEvent.click(screen.getByTestId('perf-endpoint-sample-report / chart / risk-distribution'));

    expect(screen.getByTestId('perf-sample-request-body')).toHaveTextContent('2026-08-01');
    expect(screen.getByTestId('perf-sample-response-body')).toHaveTextContent('rate limited');
  });

  it('closes again without leaving the row unusable', async () => {
    render(<EndpointResults endpoints={[endpoint()]} samplesByEndpoint={{ [sample.name]: sample }} />);

    await userEvent.click(screen.getByTestId('perf-endpoint-sample-report / chart / risk-distribution'));
    expect(screen.getByTestId('perf-sample-modal')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /close/i }));

    expect(screen.queryByTestId('perf-sample-modal')).not.toBeInTheDocument();
  });
});

describe('EndpointResults — empty request fields', () => {
  const withEmptyField = {
    name: 'running / status',
    method: 'POST',
    url: 'https://api.example.com/workflow/running/status',
    requestBody: '{"workflow_id":"","step_id":"step_02"}',
    status: 200,
    responseHeaders: { 'Content-Type': 'application/json' },
    responseBody: '{"success":false,"error":"workflow_id - String should have at least 1 character"}'
  };

  const endpointFor = (name) => endpoint({ endpoint: name });
  const openSample = async (sample) => {
    render(
      <EndpointResults
        endpoints={[endpointFor(sample.name)]}
        samplesByEndpoint={{ [sample.name]: sample }}
        onOpenEnvironmentSettings={jest.fn()}
      />
    );
    await userEvent.click(screen.getByTestId(`perf-endpoint-sample-${sample.name}`));
  };

  // An unresolved {{variable}} resolves to nothing rather than failing, so the run sends the field empty
  // for its whole duration and measures whatever the service does with a missing value.
  it('names the field the run sent empty', async () => {
    await openSample(withEmptyField);

    expect(screen.getByTestId('perf-sample-empty-fields')).toHaveTextContent('workflow_id');
  });

  it('says nothing when every field was filled', async () => {
    await openSample({ ...withEmptyField, requestBody: '{"workflow_id":"23f0a665","step_id":"step_02"}' });

    expect(screen.queryByTestId('perf-sample-empty-fields')).not.toBeInTheDocument();
  });

  // The environment editor opens as a tab, so leaving the modal up would cover the thing the reader was
  // just sent to fix.
  it('closes the modal on the way to the environment editor', async () => {
    const onOpenEnvironmentSettings = jest.fn();
    render(
      <EndpointResults
        endpoints={[endpointFor(withEmptyField.name)]}
        samplesByEndpoint={{ [withEmptyField.name]: withEmptyField }}
        onOpenEnvironmentSettings={onOpenEnvironmentSettings}
      />
    );
    await userEvent.click(screen.getByTestId(`perf-endpoint-sample-${withEmptyField.name}`));

    await userEvent.click(screen.getByTestId('perf-sample-open-env'));

    expect(onOpenEnvironmentSettings).toHaveBeenCalled();
    expect(screen.queryByTestId('perf-sample-modal')).not.toBeInTheDocument();
  });

  it('omits the affordance where no handler was given', async () => {
    render(
      <EndpointResults
        endpoints={[endpointFor(withEmptyField.name)]}
        samplesByEndpoint={{ [withEmptyField.name]: withEmptyField }}
      />
    );
    await userEvent.click(screen.getByTestId(`perf-endpoint-sample-${withEmptyField.name}`));

    expect(screen.getByTestId('perf-sample-empty-fields')).toBeInTheDocument();
    expect(screen.queryByTestId('perf-sample-open-env')).not.toBeInTheDocument();
  });
});
