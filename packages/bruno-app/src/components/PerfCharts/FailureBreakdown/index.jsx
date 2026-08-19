import React from 'react';
import StyledWrapper from './StyledWrapper';

// An endpoint is identified by the step's name, which needs no shortening. The exception is a point
// that reached us without a `name` tag, where the identity falls back to the raw URL — long enough
// to push the count off the row, so that case is reduced to its path.
const shortenEndpoint = (endpoint) => {
  try {
    return new URL(endpoint).pathname;
  } catch {
    return endpoint;
  }
};

/**
 * Why the failed requests failed.
 *
 * An error *rate* says how much broke but never what broke, which leaves the reader to reproduce
 * the run by hand to find out whether it was a 401, a 500, or a connection that never opened. k6
 * carries the reason in each failed point's tags, so it only has to be grouped and shown.
 */
const FailureBreakdown = ({ failures }) => {
  const reasons = failures || [];
  if (!reasons.length) return null;

  return (
    <StyledWrapper data-testid="perf-failure-breakdown">
      {reasons.map((reason) => (
        <div key={`${reason.status}-${reason.error}`} className="failure-reason">
          <div className="failure-reason-head">
            <span className="failure-count">{reason.count}×</span>
            <span className="failure-label">{reason.reason}</span>
            {reason.errorCode && <span className="failure-code">k6 {reason.errorCode}</span>}
          </div>
          <ul className="failure-endpoints">
            {reason.endpoints.map((endpoint) => (
              <li key={`${endpoint.method}-${endpoint.endpoint}`} title={endpoint.endpoint}>
                <span className="failure-endpoint-count">{endpoint.count}</span>
                <span className="failure-endpoint-method">{endpoint.method}</span>
                <span className="failure-endpoint-name">{shortenEndpoint(endpoint.endpoint)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </StyledWrapper>
  );
};

export default FailureBreakdown;
