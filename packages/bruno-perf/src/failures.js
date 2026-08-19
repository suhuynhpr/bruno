// k6 reports only *that* a request failed, via the `http_req_failed` rate. The reason is carried in
// that point's tags — `status` for an HTTP response, `error`/`error_code` when the request never got
// one (DNS, TLS, timeout). Without folding those together a run can only report an error *rate*,
// which is the difference between "14% of requests failed" and "every call returned 401".

const MAX_ENDPOINTS_PER_REASON = 5;

// k6 emits the numeric status only. The reason line is much faster to read with the name attached,
// and these are the codes a load test against an API actually produces.
const STATUS_TEXT = {
  0: 'no response',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  408: 'Request Timeout',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout'
};

const describeReason = ({ status, error }) => {
  if (error) return error;
  const text = STATUS_TEXT[Number(status)];
  return text ? `HTTP ${status} ${text}` : `HTTP ${status}`;
};

/**
 * Failure counts, accumulated rather than sampled.
 *
 * A live run's point buffer is capped so the charts stay cheap, so counting failures from it would
 * report the tail of the run as the whole of it. This folds each failure in as it arrives and stays
 * bounded: one entry per distinct reason, and per reason one per endpoint.
 */
const createFailureAccumulator = () => ({ byReason: {} });

const recordFailurePoint = (accumulator, point) => {
  if (point?.metric !== 'http_req_failed' || point.value !== 1) return;

  const tags = point.tags || {};
  const status = tags.status ?? '';
  const error = tags.error || '';
  const key = `${status}|${error}`;

  if (!accumulator.byReason[key]) {
    accumulator.byReason[key] = {
      status: status === '' ? null : Number(status),
      error: error || null,
      errorCode: tags.error_code || null,
      reason: describeReason({ status, error }),
      count: 0,
      endpoints: {}
    };
  }

  const reason = accumulator.byReason[key];
  reason.count += 1;

  // k6's `name` tag, which the generated script sets to the step's name — see nameTagFor. It
  // falls back to the `url` tag only for a point that arrived without one, where the raw URL is
  // still a better answer than nothing.
  const endpoint = tags.name || tags.url || '';
  const endpointKey = `${tags.method || ''} ${endpoint}`;
  if (!reason.endpoints[endpointKey]) {
    reason.endpoints[endpointKey] = { method: tags.method || null, endpoint, count: 0 };
  }
  reason.endpoints[endpointKey].count += 1;
};

/**
 * Reasons ordered by count so the dominant failure reads first, each with its worst endpoints.
 * The endpoint list is capped; `count` is always the full total for that reason.
 */
const accumulatedFailures = (accumulator) =>
  Object.values(accumulator?.byReason || {})
    .sort((a, b) => b.count - a.count)
    .map((reason) => ({
      status: reason.status,
      error: reason.error,
      errorCode: reason.errorCode,
      reason: reason.reason,
      count: reason.count,
      endpoints: Object.values(reason.endpoints)
        .sort((a, b) => b.count - a.count)
        .slice(0, MAX_ENDPOINTS_PER_REASON)
    }));

/** Same result, for a caller that already holds every point of the run — `bru perf` does. */
const summarizeFailures = (metrics = []) => {
  const accumulator = createFailureAccumulator();
  for (const point of metrics) recordFailurePoint(accumulator, point);
  return accumulatedFailures(accumulator);
};

const mergeFailureAccumulators = (accumulators) => {
  const merged = createFailureAccumulator();
  for (const accumulator of accumulators) {
    for (const [key, reason] of Object.entries(accumulator?.byReason || {})) {
      if (!merged.byReason[key]) {
        merged.byReason[key] = { ...reason, endpoints: {} };
        merged.byReason[key].count = 0;
      }
      merged.byReason[key].count += reason.count;
      for (const [endpointKey, endpoint] of Object.entries(reason.endpoints)) {
        if (!merged.byReason[key].endpoints[endpointKey]) {
          merged.byReason[key].endpoints[endpointKey] = { ...endpoint, count: 0 };
        }
        merged.byReason[key].endpoints[endpointKey].count += endpoint.count;
      }
    }
  }
  return merged;
};

module.exports = {
  createFailureAccumulator,
  recordFailurePoint,
  accumulatedFailures,
  mergeFailureAccumulators,
  summarizeFailures,
  MAX_ENDPOINTS_PER_REASON
};
