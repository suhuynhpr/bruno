import React, { useState } from 'react';
import Modal from 'components/Modal/index';
import StyledWrapper from './StyledWrapper';

/**
 * Pretty-printed when the payload is JSON, verbatim otherwise. An unparseable body is shown as it
 * arrived rather than as an error — an HTML error page or a truncated response is exactly what the
 * reader opened this to see.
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

const statusLabelFor = (failure) => (failure.status ? failure.status : 'no response');

/**
 * The responses that actually failed an endpoint's assertions.
 *
 * The table above says an endpoint answered wrongly 3 times out of 546 and can say nothing more: a k6
 * check contributes a pass/fail rate and tags, never the payload. So the script records the response at
 * the moment a check fails, and this is where those recordings are read. A `200` carrying
 * `{"success":false,"error":"…"}` is the case this exists for — the run reports it as a clean pass on
 * every latency and error-rate reading, and the message naming the real problem is only here.
 */
const FailureModal = ({ endpoint, failures, onClose }) => {
  const [selected, setSelected] = useState(0);
  const failure = failures[selected];

  return (
    <Modal size="lg" title={`Failures — ${endpoint}`} handleCancel={onClose} hideFooter>
      <StyledWrapper data-testid="perf-failure-modal">
        {/* Several captures rather than one: an endpoint can fail two ways at once, and a single
            payload would present whichever arrived first as the whole story. */}
        {failures.length > 1 && (
          <div className="failure-tabs" role="tablist">
            {failures.map((item, index) => (
              <button
                key={index}
                type="button"
                role="tab"
                aria-selected={index === selected}
                className={`failure-tab${index === selected ? ' is-active' : ''}`}
                onClick={() => setSelected(index)}
                data-testid={`perf-failure-tab-${index}`}
              >
                {statusLabelFor(item)}
                {item.durationMs === null ? '' : ` · ${Math.round(item.durationMs)} ms`}
              </button>
            ))}
          </div>
        )}

        <div className="failure-line">
          <span className="failure-method">{failure.method || '—'}</span>
          <span className="failure-url" title={failure.url || ''}>{failure.url || '—'}</span>
          <span className={`failure-status ${statusClassFor(failure.status)}`}>{statusLabelFor(failure)}</span>
        </div>

        {/* Which assertions failed, not merely that one did: a step asserting three things reports a
            single boolean through k6, so the names are recovered when the failure is recorded. */}
        <p className="failure-checks" data-testid="perf-failure-checks">
          {failure.failedChecks.length ? (
            <>
              Failed: {failure.failedChecks.map((check) => (
                <span key={check} className="failure-check-chip">{check}</span>
              ))}
            </>
          ) : (
            'The check failed but no individual assertion could be named.'
          )}
        </p>

        {/* k6 reports a request that never got a response with status 0 and the reason here, so for a
            connection reset or a TLS failure this line is the entire diagnosis. */}
        {failure.error && (
          <p className="failure-error" data-testid="perf-failure-error">
            <strong>Transport error:</strong> {failure.error}
          </p>
        )}

        <h4 className="failure-heading">Response body</h4>
        {failure.responseBody ? (
          <pre className="failure-body" data-testid="perf-failure-response-body">{formatBody(failure.responseBody)}</pre>
        ) : (
          <p className="failure-empty">
            The response had no body{failure.status ? '.' : ' — the request never reached the server.'}
          </p>
        )}

        <h4 className="failure-heading">Request body</h4>
        {failure.requestBody ? (
          <pre className="failure-body" data-testid="perf-failure-request-body">{formatBody(failure.requestBody)}</pre>
        ) : (
          <p className="failure-empty">This request sent no body.</p>
        )}

        <h4 className="failure-heading">Response headers</h4>
        {Object.keys(failure.responseHeaders || {}).length ? (
          <pre className="failure-body failure-headers">
            {Object.entries(failure.responseHeaders).map(([name, value]) => `${name}: ${value}`).join('\n')}
          </pre>
        ) : (
          <p className="failure-empty">No headers were recorded.</p>
        )}

        <p className="failure-note">
          Recorded as the assertion failed, capped per virtual user and per endpoint — so these are the
          first failures of the run, not all of them. Values that look like credentials are replaced with{' '}
          <code>&lt;redacted&gt;</code> before the payload leaves k6&apos;s output.
        </p>
      </StyledWrapper>
    </Modal>
  );
};

export default FailureModal;
