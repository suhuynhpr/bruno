const { buildScenario, validateLoadProfile } = require('./load-profile');
const { checkEntriesForStep } = require('./assertions');
const {
  toJsLiteral,
  segmentsToJsExpression,
  assertDataSourceForColumns,
  buildDataSourceInit,
  buildRowBinding
} = require('./segments');

const HTTP_METHODS_WITH_BODY = ['post', 'put', 'patch', 'delete'];

const buildHeaderEntries = (headerSegments) =>
  (headerSegments || []).map((h) => `${toJsLiteral(h.name)}: ${segmentsToJsExpression(h.segments)}`).join(', ');

/**
 * `request` is already fully interpolated and auth-resolved by the caller (see bruno-app's
 * buildK6Request, which mirrors the Generate Code snippet pipeline), and delivered as template
 * segments so a data-file column can be resolved per iteration rather than frozen at build time —
 * this only turns those segments into a runnable k6 script. k6's JSON output (`--out json=-`)
 * emits one metric point per line; this script only needs to declare thresholds and the request
 * loop, metric collection happens on the electron side.
 */
const buildK6Script = ({ request, config, dataSource }) => {
  const thresholds = config?.thresholds || {};

  validateLoadProfile(config);

  assertDataSourceForColumns(
    [request?.urlSegments || [], request?.bodyTextSegments || [], ...(request?.headerSegments || []).map((h) => h.segments)],
    dataSource
  );

  const method = String(request?.method || 'GET').toLowerCase();
  const scenario = buildScenario({ config, exec: 'default' });

  const urlExpr = segmentsToJsExpression(request?.urlSegments);
  const headerEntries = buildHeaderEntries(request?.headerSegments);
  const hasBody
    = HTTP_METHODS_WITH_BODY.includes(method) && request?.bodyTextSegments !== undefined && request?.bodyTextSegments !== null;
  const bodyExpr = hasBody ? segmentsToJsExpression(request.bodyTextSegments) : 'null';

  const p95 = Number(thresholds.p95Ms) || 500;
  const maxErrorRate = Number(thresholds.maxErrorRate) || 0.01;
  // k6 would otherwise default this tag to the URL, which fragments per-endpoint grouping across
  // every distinct data-file row — see nameTagFor in flow-script-builder.
  const nameTag = String(request?.name || '').trim() || 'request';

  const dataInit = dataSource ? buildDataSourceInit(dataSource.jsonPath) : '';
  const rowBinding = dataSource ? `${buildRowBinding(dataSource.mode)}\n` : '';

  return `import http from 'k6/http';
import { check, sleep } from 'k6';
${dataInit}
export const options = {
  scenarios: { load: ${JSON.stringify(scenario)} },
  thresholds: {
    http_req_duration: ['p(95)<${p95}'],
    http_req_failed: ['rate<${maxErrorRate}']
  }
};

export default function () {
${rowBinding}  const res = http.request(${toJsLiteral(method.toUpperCase())}, ${urlExpr}, ${bodyExpr}, { headers: { ${headerEntries} }, tags: { name: ${toJsLiteral(nameTag)} } });
  check(res, { ${checkEntriesForStep({ kind: 'http', name: nameTag }, 0).join(', ')} }, { name: ${toJsLiteral(nameTag)} });
  sleep(${Number(config?.sleepSeconds) || 1});
}
`;
};

module.exports = { buildK6Script };
