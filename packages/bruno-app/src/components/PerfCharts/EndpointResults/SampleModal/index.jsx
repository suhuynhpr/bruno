import React from 'react';
import { IconAlertTriangle } from '@tabler/icons';
import { emptyRequestFields } from '@usebruno/perf';
import Modal from 'components/Modal/index';
import StyledWrapper from './StyledWrapper';

/**
 * Pretty-printed when the payload is JSON, verbatim otherwise. An unparseable body is shown as it
 * arrived rather than as an error — a truncated response or an HTML error page is exactly what the reader
 * opened this to see.
 */
const formatBody = (body) => {
  if (!body) return null;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
};

const statusClassFor = (status) => {
  if (!status) return 'is-error';
  if (status >= 500) return 'is-error';
  if (status >= 400) return 'is-warn';
  return 'is-ok';
};

/**
 * The one request and response recorded for an endpoint.
 *
 * The readings say how fast an endpoint was; they cannot say whether it did the work. A run against a
 * service that answers `200 {"error":"..."}` reports a clean pass at full throughput, and this is the only
 * place that shows it. Captured on the script's first iteration, so it is one sample per run — not the
 * request the reader was looking at, but a representative one.
 */
const SampleModal = ({ endpoint, sample, onClose, onOpenEnvironmentSettings }) => {
  const emptyFields = emptyRequestFields(sample.requestBody);

  return (
    <Modal size="lg" title={endpoint} handleCancel={onClose} hideFooter>
      <StyledWrapper data-testid="perf-sample-modal">
        <div className="sample-line">
          <span className="sample-method">{sample.method || '—'}</span>
          <span className="sample-url" title={sample.url || ''}>{sample.url || '—'}</span>
          <span className={`sample-status ${statusClassFor(sample.status)}`}>
            {sample.status === null ? 'no response' : sample.status}
          </span>
        </div>

        {/* An unresolved {{variable}} sends an empty field silently for the whole run, and a service that
          answers that with a validation error at HTTP 200 reports as a clean pass. Naming the field here is
          what turns a wasted run into a one-line diagnosis. */}
        {emptyFields.length > 0 && (
          <p className="sample-warning" data-testid="perf-sample-empty-fields">
            <IconAlertTriangle size={14} className="flex-shrink-0" />
            <span>
              {emptyFields.length === 1 ? 'Field' : 'Fields'} sent empty:{' '}
              <strong>{emptyFields.join(', ')}</strong>. An unresolved <code>{'{{variable}}'}</code> resolves to
              nothing rather than failing, so the run measured whatever the service does with a missing value.
              {onOpenEnvironmentSettings && (
                <>
                  {' '}
                  <button type="button" className="sample-fix" onClick={onOpenEnvironmentSettings} data-testid="perf-sample-open-env">
                    Open environment settings
                  </button>
                </>
              )}
            </span>
          </p>
        )}

        {/* Only what the run sent, and never the request headers — those carry the resolved Authorization,
          and they are already readable on the request's own tab. */}
        <h4 className="sample-heading">Request body</h4>
        {sample.requestBody ? (
          <pre className="sample-body" data-testid="perf-sample-request-body">{formatBody(sample.requestBody)}</pre>
        ) : (
          <p className="sample-empty">This request sent no body.</p>
        )}

        <h4 className="sample-heading">Response headers</h4>
        {Object.keys(sample.responseHeaders || {}).length ? (
          <pre className="sample-body sample-headers">
            {Object.entries(sample.responseHeaders).map(([name, value]) => `${name}: ${value}`).join('\n')}
          </pre>
        ) : (
          <p className="sample-empty">No headers were recorded.</p>
        )}

        <h4 className="sample-heading">Response body</h4>
        {sample.responseBody ? (
          <pre className="sample-body" data-testid="perf-sample-response-body">{formatBody(sample.responseBody)}</pre>
        ) : (
          <p className="sample-empty">The response had no body.</p>
        )}

        <p className="sample-note">
          One sample from the run&apos;s first iteration, truncated. Values that look like credentials are
          replaced with <code>&lt;redacted&gt;</code> before the sample leaves k6&apos;s output — a response
          that echoes the request would otherwise carry the token here.
        </p>
      </StyledWrapper>
    </Modal>
  );
};

export default SampleModal;
