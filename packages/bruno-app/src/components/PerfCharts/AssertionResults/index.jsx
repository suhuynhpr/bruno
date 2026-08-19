import React, { useState } from 'react';
import { IconAlertTriangle, IconCheck } from '@tabler/icons';
import FailureModal from './FailureModal';
import StyledWrapper from './StyledWrapper';

const formatPercent = (value) => `${(value * 100).toFixed(2)}%`;

/**
 * How each assertion fared over the whole run.
 *
 * A pass rate rather than a yes/no, because under load an assertion is evaluated thousands of times
 * and the interesting answer is usually neither "always" nor "never": an endpoint returning the right
 * body 99.4% of the time is a finding that a single boolean would report as an outright failure and a
 * threshold alone would report only as a verdict.
 *
 * Grouped by the same `name` tag the endpoint table uses, so the row naming a broken assertion sits
 * under the endpoint whose latency is listed a few rows above it.
 *
 * A failed count is a link into the responses that failed. On its own the rate says an endpoint answered
 * wrongly and nothing about how, because a k6 check carries no payload — so the script records the
 * response as the check fails, and the count is where those recordings are reached.
 */
const AssertionResults = ({ checks, failuresByEndpoint = {} }) => {
  const [openEndpoint, setOpenEndpoint] = useState(null);

  if (!checks?.length) return null;

  const openFailures = openEndpoint ? failuresByEndpoint[openEndpoint] : null;

  return (
    <StyledWrapper data-testid="perf-assertion-results">
      <table>
        <thead>
          <tr>
            <th>Endpoint</th>
            <th>Assertion</th>
            <th className="numeric">Passed</th>
            <th className="numeric">Failed</th>
            <th className="numeric">Pass rate</th>
          </tr>
        </thead>
        <tbody>
          {checks.map(({ endpoint, check, passed, failed, passRate }) => (
            <tr
              key={`${endpoint} ${check}`}
              className={failed > 0 ? 'is-failed' : ''}
              data-testid={`perf-assertion-row-${check}`}
            >
              <td className="assertion-endpoint" title={endpoint}>{endpoint}</td>
              <td className="assertion-name">
                {failed > 0
                  ? <IconAlertTriangle size={12} className="flex-shrink-0" />
                  : <IconCheck size={12} className="flex-shrink-0" />}
                {check}
              </td>
              <td className="numeric">{passed}</td>
              <td className={`numeric${failed > 0 ? ' is-over' : ''}`}>
                {/* A count with nothing recorded behind it stays plain text: the per-VU budget can be
                    spent before a rarely-failing endpoint gets its turn, and a control that opens an
                    empty modal is worse than no control. */}
                {failed > 0 && failuresByEndpoint[endpoint]?.length ? (
                  <button
                    type="button"
                    className="failure-open"
                    onClick={() => setOpenEndpoint(endpoint)}
                    data-testid={`perf-assertion-failures-${endpoint}`}
                  >
                    {failed}
                  </button>
                ) : (
                  failed
                )}
              </td>
              <td className={`numeric${failed > 0 ? ' is-over' : ''}`}>{formatPercent(passRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {openFailures?.length ? (
        <FailureModal endpoint={openEndpoint} failures={openFailures} onClose={() => setOpenEndpoint(null)} />
      ) : null}
    </StyledWrapper>
  );
};

export default AssertionResults;
