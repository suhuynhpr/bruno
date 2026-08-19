const { buildScenario, validateLoadProfile, readLoadModel } = require('./load-profile');
const { nameTagFor, endpointThresholdEntries } = require('./endpoints');
const { checkEntriesForStep } = require('./assertions');
const { buildSampleLines, SAMPLE_IMPORT } = require('./samples');
const {
  failureHelperLines,
  failureChecksDeclaration,
  buildFailureCaptureLines
} = require('./failureSamples');
const {
  toJsLiteral,
  segmentsToJsExpression,
  assertDataSourceForColumns,
  buildDataSourceInit,
  buildRowBinding
} = require('./segments');

const HTTP_METHODS_WITH_BODY = ['post', 'put', 'patch', 'delete'];
const IDENTIFIER_PATTERN = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;
// How long a WS step waits for a response before giving up and moving to the next step —
// closes as soon as a message arrives, so this is only a safety net against a server that never
// replies (which would otherwise hang the VU's iteration forever).
const WS_STEP_TIMEOUT_MS = 5000;

/**
 * Splits `totalVus` across flows proportional to `weightPercent`, using largest-remainder
 * rounding so the allocated counts always sum to exactly `totalVus` — rounding each flow's
 * share independently can over- or under-shoot the total.
 *
 * A flow with a nonzero weight is guaranteed at least 1 VU, borrowing capacity from the
 * flow currently holding the largest allocation: k6 rejects a `ramping-vus` scenario whose
 * every stage targets 0, so a low-weight flow flooring to 0 would otherwise crash the whole
 * multi-flow run, not just silently under-serve that flow.
 */
const allocateVusByWeight = (totalVus, flows) => {
  const rawShares = flows.map((flow) => (totalVus * flow.weightPercent) / 100);
  const allocations = rawShares.map(Math.floor);

  flows.forEach((flow, index) => {
    if (flow.weightPercent > 0 && allocations[index] === 0) {
      const donorIndex = allocations.indexOf(Math.max(...allocations));
      allocations[donorIndex] -= 1;
      allocations[index] = 1;
    }
  });

  const remainder = totalVus - allocations.reduce((sum, v) => sum + v, 0);
  const byFractionDesc = rawShares
    .map((share, index) => ({ index, fraction: share - Math.floor(share) }))
    .sort((a, b) => b.fraction - a.fraction);

  for (let i = 0; i < remainder; i++) {
    allocations[byFractionDesc[i].index] += 1;
  }

  return allocations;
};

/**
 * A scenario key is emitted as a k6 `export function` name, so it has to be a valid JS identifier.
 * A flow's uid is not — `uuid()` produces hyphens, which would make the generated script fail to
 * parse. The index prefix keeps keys unique even when two uids sanitize to the same characters,
 * and the sanitized uid is kept after it so a scenario stays recognisable in k6's own output.
 */
const scenarioKeyForFlow = (flow, index) => `flow_${index}_${String(flow.uid).replace(/[^a-zA-Z0-9_$]/g, '_')}`;

/**
 * Where an extracted value is read from. `body` is the original (and default) behaviour — a
 * property path into the parsed JSON response. The rest exist because the values that actually
 * need correlating in a real flow frequently aren't in a JSON body: a redirect target lives in
 * the `Location` header, a session in `Set-Cookie`, and a CSRF token in an HTML page that has no
 * parseable structure at all.
 */
const EXTRACT_SOURCES = ['body', 'header', 'status', 'regex'];
const DEFAULT_EXTRACT_SOURCE = 'body';

const validateExtractVar = ({ name, source, path }, flow, declaredNames) => {
  if (!IDENTIFIER_PATTERN.test(name)) {
    throw new Error(`"${name}" is not a valid extract-var name in flow "${flow.name}" — use letters, numbers, and underscores only.`);
  }
  if (declaredNames.has(name)) {
    throw new Error(`Extract var "${name}" is declared more than once in flow "${flow.name}" — variable names must be unique within a flow.`);
  }
  if (!EXTRACT_SOURCES.includes(source)) {
    throw new Error(`Extract var "${name}" in flow "${flow.name}" has an unknown source "${source}". Supported: ${EXTRACT_SOURCES.join(', ')}.`);
  }
  if (source !== 'status' && !String(path || '').trim()) {
    throw new Error(`Extract var "${name}" in flow "${flow.name}" needs a ${source === 'regex' ? 'pattern' : 'path'}.`);
  }
  // Compiling here turns a typo'd pattern into an error naming the variable, rather than a k6
  // runtime throw on the first iteration of the run.
  if (source === 'regex') {
    try {
      new RegExp(path);
    } catch (error) {
      throw new Error(`Extract var "${name}" in flow "${flow.name}" has an invalid regex: ${error.message}`);
    }
  }
};

const declareExtractVars = (extractVars, flow, declaredNames, valueExprFor) =>
  (extractVars || []).map((extractVar) => {
    const source = extractVar.source || DEFAULT_EXTRACT_SOURCE;
    validateExtractVar({ ...extractVar, source }, flow, declaredNames);
    declaredNames.add(extractVar.name);
    return `  let ${extractVar.name} = ${valueExprFor(source, extractVar.path)};`;
  });

const buildHttpStepLines = (step, stepIndex, flow, declaredNames, { recordSamples, ownerIndex }) => {
  const method = String(step.method || 'GET').toLowerCase();
  const urlExpr = segmentsToJsExpression(step.urlSegments);
  const headerEntries = (step.headerSegments || [])
    .map((h) => `${toJsLiteral(h.name)}: ${segmentsToJsExpression(h.segments)}`)
    .join(', ');
  const hasBody = HTTP_METHODS_WITH_BODY.includes(method) && step.bodyTextSegments !== null && step.bodyTextSegments !== undefined;
  const bodyExpr = hasBody ? segmentsToJsExpression(step.bodyTextSegments) : 'null';
  const responseVar = `res_${stepIndex}`;
  // One tag value for both the request's metrics and its checks, so an assertion's result groups
  // under the same endpoint its latency does. k6 does not carry a request's tags onto a check —
  // check() takes its own — which is why this is passed twice rather than inherited.
  const nameTag = toJsLiteral(nameTagFor(step, stepIndex));

  // The check's own verdict is what gates the failure capture, so a failing response is recorded
  // without re-deciding whether it failed — one source of truth for "did this pass".
  const checkResultVar = `ok_${stepIndex}`;

  return [
    `  const ${responseVar} = http.request(${toJsLiteral(method.toUpperCase())}, ${urlExpr}, ${bodyExpr}, { headers: { ${headerEntries} }, tags: { name: ${nameTag} } });`,
    `  ${recordSamples ? `const ${checkResultVar} = ` : ''}check(${responseVar}, { ${checkEntriesForStep(step, stepIndex).join(', ')} }, { name: ${nameTag} });`,
    ...(recordSamples ? buildFailureCaptureLines(step, stepIndex, ownerIndex, responseVar, checkResultVar) : []),
    // After the check, before the extract vars: the sample is a record of what came back, and the
    // extract vars read from the same response, so a failure to capture must not affect them.
    ...(recordSamples ? buildSampleLines(step, stepIndex, responseVar) : []),
    ...declareExtractVars(step.extractVars, flow, declaredNames, (source, path) => {
      if (source === 'header') return `header(${responseVar}, ${toJsLiteral(path)})`;
      if (source === 'status') return `${responseVar}.status`;
      if (source === 'regex') return `firstMatch(${responseVar}.body, ${toJsLiteral(path)})`;
      return `${responseVar}.json(${toJsLiteral(path)})`;
    })
  ];
};

const buildWsStepLines = (step, stepIndex, flow, declaredNames, { recordSamples, ownerIndex }) => {
  const urlExpr = segmentsToJsExpression(step.urlSegments);
  const headerEntries = (step.headerSegments || [])
    .map((h) => `${toJsLiteral(h.name)}: ${segmentsToJsExpression(h.segments)}`)
    .join(', ');
  const messageExprs = (step.messageSegments || []).map(segmentsToJsExpression);
  const responseVar = `res_${stepIndex}`;
  const messageVar = `wsMsg_${stepIndex}`;
  const nameTag = toJsLiteral(nameTagFor(step, stepIndex));

  return [
    `  let ${messageVar} = null;`,
    `  const ${responseVar} = ws.connect(${urlExpr}, { headers: { ${headerEntries} }, tags: { name: ${nameTag} } }, function (socket) {`,
    `    socket.on('open', function () {`,
    ...messageExprs.map((expr) => `      socket.send(${expr});`),
    `    });`,
    `    socket.on('message', function (data) {`,
    `      if (${messageVar} === null) { ${messageVar} = data; socket.close(); }`,
    `    });`,
    `    socket.setTimeout(function () { socket.close(); }, ${WS_STEP_TIMEOUT_MS});`,
    `  });`,
    `  ${recordSamples ? `const ok_${stepIndex} = ` : ''}check(${responseVar}, { ${checkEntriesForStep(step, stepIndex).join(', ')} }, { name: ${nameTag} });`,
    // A failed handshake leaves no body and no timings to read, but the status and the transport error
    // are the whole diagnosis there, and they exist nowhere else once the iteration ends.
    ...(recordSamples ? buildFailureCaptureLines(step, stepIndex, ownerIndex, responseVar, `ok_${stepIndex}`) : []),
    // A WS step has both a handshake response (headers/status) and a first message (body/regex),
    // so the two source families read from different variables here.
    ...declareExtractVars(step.extractVars, flow, declaredNames, (source, path) => {
      if (source === 'header') return `header(${responseVar}, ${toJsLiteral(path)})`;
      if (source === 'status') return `${responseVar}.status`;
      if (source === 'regex') return `firstMatch(${messageVar}, ${toJsLiteral(path)})`;
      return `(${messageVar} ? pluck(JSON.parse(${messageVar}), ${toJsLiteral(path)}) : undefined)`;
    })
  ];
};

/**
 * A flow cannot re-declare a name the setup phase already provides: both compile to a binding of the
 * same identifier in the same function, so the generated script would not parse. Caught here rather
 * than by the per-flow duplicate check, which would blame the flow for declaring it twice.
 */
const assertNoSetupVarShadowing = (flows, setupNames) => {
  if (!setupNames.size) return;

  for (const flow of flows) {
    for (const step of flow.steps) {
      for (const extractVar of step.extractVars || []) {
        if (setupNames.has(extractVar.name)) {
          throw new Error(
            `"${extractVar.name}" is captured in the setup step and again in flow "${flow.name}". Setup values are available to every flow, so rename the one in the flow.`
          );
        }
      }
    }
  }
};

/**
 * `setup()` runs once, before any VU exists, so there is no "current row" for it to draw from — the
 * row binding is per-VU per-iteration. Left to reach k6 this is a ReferenceError on the first line of
 * the run; named here it points at the step to fix.
 */
const assertSetupTakesNoDataRow = (setupSteps) => {
  for (const step of setupSteps) {
    const segmentLists = [
      step.urlSegments || [],
      step.bodyTextSegments || [],
      ...(step.headerSegments || []).map((h) => h.segments),
      ...(step.messageSegments || [])
    ];
    const column = segmentLists.flat().find((segment) => segment && 'dataColumn' in segment);
    if (column) {
      throw new Error(
        `The setup step references "{{${column.dataColumn}}}" from the data file, but setup runs once before any virtual user exists, so there is no row to read. Use an environment variable instead.`
      );
    }
  }
};

/**
 * Setup requests are excluded from the run's measurements — k6 tags them `::setup` and both hosts drop
 * those points — so an assertion declared on one would be evaluated and then discarded, reporting
 * nothing either way. Refused rather than emitted: a declaration that cannot be reported is worse
 * than no declaration, because the editor shows it as though the run were checking it.
 */
const assertSetupHasNoAssertions = (setupSteps) => {
  const step = setupSteps.find((candidate) => candidate.assertions?.length);
  if (!step) return;

  throw new Error(
    `The setup step "${step.name}" declares an assertion, but setup runs outside the measured load and its results are not collected. Assert on the flow step that uses the value instead.`
  );
};

/**
 * `recordSamples` is false for the setup phase, and that is not a preference — it is required.
 *
 * The sample is guarded on `exec.scenario.iterationInTest`, and k6 refuses to answer that outside a VU:
 * verified against k6 v2.2.0, reading it inside `setup()` throws "getting scenario information outside of
 * the VU context is not supported". A throw in `setup()` aborts the whole run, so emitting the sample
 * there does not merely fail to record — it stops every test that has a setup phase from running at all.
 *
 * Nothing is lost by leaving it out: k6 tags setup requests `::setup` and both hosts drop those points, so
 * a sample recorded there would be discarded — the same reason an assertion on a setup step is refused.
 */
const buildStepLines = (steps, owner, declaredNames, { recordSamples = true, ownerIndex = 0 } = {}) => {
  const lines = [];
  steps.forEach((step, stepIndex) => {
    const options = { recordSamples, ownerIndex };
    lines.push(
      ...(step.kind === 'ws'
        ? buildWsStepLines(step, stepIndex, owner, declaredNames, options)
        : buildHttpStepLines(step, stepIndex, owner, declaredNames, options))
    );
  });
  return lines;
};

const setupVarNames = (setup) =>
  (setup?.steps || []).flatMap((step) => (step.extractVars || []).map((extractVar) => extractVar.name));

/**
 * The once-per-run login phase.
 *
 * k6 runs `setup()` a single time before any VU starts and hands its return value to every exec
 * function, which is the only way a credential can be *obtained by the test* rather than frozen into
 * the script when it was generated. A token interpolated at build time is fine for a 30-second run
 * and useless for a soak: it expires partway through and the rest of the run reads as the target
 * rejecting every request.
 *
 * Its requests are deliberately not part of the measurement — see the `::setup` group tag k6 puts on
 * them, which both hosts filter out. One unloaded login says nothing about capacity, and listing it
 * beside the endpoints under test invites reading it as if it did.
 */
const buildSetupFunction = (setup) => {
  const names = setupVarNames(setup);
  if (!names.length && !(setup?.steps || []).length) return '';

  const declaredNames = new Set();
  const lines = buildStepLines(setup.steps, { name: 'Setup' }, declaredNames, { recordSamples: false });
  const returned = names.map((name) => `${toJsLiteral(name)}: ${name}`).join(', ');

  return `export function setup() {
${lines.join('\n')}
  return { ${returned} };
}

`;
};

/**
 * Setup values arrive as one object per VU; binding them to locals up front means a `{{token}}`
 * token in a request compiles to the same bare identifier an in-flow extract var does, so the
 * segment layer never has to know where a value came from.
 */
const buildSetupBindings = (setup) =>
  setupVarNames(setup)
    .map((name) => `  const ${name} = __setup[${toJsLiteral(name)}];`)
    .join('\n');

const buildFlowFunctionBody = (flow, declaredNames, ownerIndex) =>
  buildStepLines(flow.steps, flow, declaredNames, { ownerIndex }).join('\n');

// Simple dot-path lookup for a WS step's extracted value — mirrors k6's own `res.json(selector)`
// used on the HTTP path, so both step kinds share one "property path" convention for users.
const PLUCK_HELPER = 'function pluck(obj, path) {\n  return path.split(\'.\').reduce(function (o, k) { return (o == null) ? undefined : o[k]; }, obj);\n}\n\n';

// Header names are case-insensitive per RFC 9110, and k6 canonicalises them ('set-cookie' arrives
// as 'Set-Cookie'), so a literal key lookup would miss whatever casing the user typed.
const HEADER_HELPER
  = 'function header(res, name) {\n'
    + '  var target = String(name).toLowerCase();\n'
    + '  var headers = (res && res.headers) || {};\n'
    + '  var keys = Object.keys(headers);\n'
    + '  for (var i = 0; i < keys.length; i++) {\n'
    + '    if (keys[i].toLowerCase() === target) return headers[keys[i]];\n'
    + '  }\n'
    + '  return undefined;\n'
    + '}\n\n';

// Returns the first capture group when the pattern has one, else the whole match — so
// `token=(\\w+)` yields just the token, while a pattern with no group still yields something.
const REGEX_HELPER
  = 'function firstMatch(text, pattern) {\n'
    + '  var match = String(text == null ? \'\' : text).match(new RegExp(pattern));\n'
    + '  if (!match) return undefined;\n'
    + '  return match[1] !== undefined ? match[1] : match[0];\n'
    + '}\n\n';

const usesExtractSource = (steps, predicate) =>
  steps.some((step) => (step.extractVars || []).some((v) => predicate(v.source || DEFAULT_EXTRACT_SOURCE, step)));

/**
 * Turns a list of resolved flows (see bruno-app's buildK6FlowRequest) into a k6 script with one
 * scenario and one exec function per flow, each sized to its share of the total VUs by
 * `weightPercent`. k6 tags every http_req_duration/http_reqs/http_req_failed Point with the
 * scenario name that produced it (`data.tags.scenario`) — that tag is how the electron IPC layer
 * routes streamed metrics back to their flow. The `vus` metric itself has no such tag; k6 only
 * reports it as one global gauge across all scenarios.
 */
const buildK6FlowScript = ({ flows, config, dataSource, setup }) => {
  validateLoadProfile(config);

  const setupSteps = setup?.steps || [];
  const setupNames = new Set(setupVarNames(setup));
  assertNoSetupVarShadowing(flows, setupNames);
  assertSetupTakesNoDataRow(setupSteps);
  assertSetupHasNoAssertions(setupSteps);

  const totalVus = Math.max(1, Number(config?.vus) || 1);
  const thresholds = config?.thresholds || {};
  const p95 = Number(thresholds.p95Ms) || 500;
  const maxErrorRate = Number(thresholds.maxErrorRate) || 0.01;

  // Under arrival-rate the split is expressed as a fraction of the target rate rather than a
  // whole number of VUs, so the largest-remainder VU allocation doesn't apply.
  const usesArrivalRate = readLoadModel(config) === 'arrival-rate';
  const vusPerFlow = usesArrivalRate ? [] : allocateVusByWeight(totalVus, flows);
  const allSteps = [...setupSteps, ...flows.flatMap((flow) => flow.steps)];

  assertDataSourceForColumns(
    allSteps.flatMap((step) => [
      step.urlSegments || [],
      step.bodyTextSegments || [],
      ...(step.headerSegments || []).map((h) => h.segments),
      ...(step.messageSegments || [])
    ]),
    dataSource
  );
  const usesHttp = allSteps.some((step) => step.kind !== 'ws');
  // Only a flow's steps record samples, so only they need `exec.scenario`.
  const recordsSamples = flows.some((flow) => flow.steps.some((step) => step.kind !== 'ws'));
  // Unlike samples, a ws step can report a failure — a refused handshake is diagnosable from its status
  // alone — so this covers every flow step rather than only the http ones.
  const recordsFailures = flows.some((flow) => flow.steps.length > 0);
  const usesWs = allSteps.some((step) => step.kind === 'ws');
  const usesPluck = usesExtractSource(allSteps, (source, step) => step.kind === 'ws' && source === 'body');
  const usesHeaderHelper = usesExtractSource(allSteps, (source) => source === 'header');
  const usesRegexHelper = usesExtractSource(allSteps, (source) => source === 'regex');
  const helpers = [usesPluck ? PLUCK_HELPER : '', usesHeaderHelper ? HEADER_HELPER : '', usesRegexHelper ? REGEX_HELPER : ''].join('');

  // The per-VU budget and one assertion array per step, built once at module load rather than per
  // iteration — a run at 200 VUs evaluates these paths millions of times, and only the failing ones
  // need them. Emitted only when a flow step exists to fail: the setup phase records no failures, for
  // the same reason it records no samples, so a setup-only script carries none of this.
  const failureCapture = recordsFailures
    ? `${failureHelperLines().join('\n')}\n${flows
      .flatMap((flow, flowIndex) => flow.steps.map((step, stepIndex) => failureChecksDeclaration(step, stepIndex, flowIndex)))
      .join('\n')}\n\n`
    : '';

  const scenarios = flows.reduce((acc, flow, index) => {
    acc[scenarioKeyForFlow(flow, index)] = buildScenario({
      config: usesArrivalRate ? config : { ...config, vus: vusPerFlow[index] },
      exec: scenarioKeyForFlow(flow, index),
      share: usesArrivalRate ? flow.weightPercent / 100 : 1
    });
    return acc;
  }, {});

  const rowBinding = dataSource ? `${buildRowBinding(dataSource.mode)}\n` : '';
  const setupBindings = buildSetupBindings(setup);
  // The parameter is only named when there is something to read from it, so a script with no setup
  // phase is byte-for-byte what it was before the phase existed.
  const setupParam = setupNames.size ? '__setup' : '';
  const functions = flows
    .map((flow, index) => {
      // Seeded with the setup names so a flow re-declaring one is caught as the duplicate it is,
      // rather than emitting two bindings for the same identifier.
      const declaredNames = new Set(setupNames);
      const bindings = setupBindings ? `${setupBindings}\n` : '';
      return `export function ${scenarioKeyForFlow(flow, index)}(${setupParam}) {\n${bindings}${rowBinding}${buildFlowFunctionBody(flow, declaredNames, index)}\n  sleep(${Number(config?.sleepSeconds) || 1});\n}`;
    })
    .join('\n\n');

  const imports = [
    usesHttp ? 'import http from \'k6/http\';' : null,
    // Only the http path records samples, and only it needs `exec.scenario` to scope them per flow.
    recordsSamples ? SAMPLE_IMPORT : null,
    usesWs ? 'import ws from \'k6/ws\';' : null,
    'import { check, sleep } from \'k6\';'
  ].filter(Boolean).join('\n');

  const dataInit = dataSource ? buildDataSourceInit(dataSource.jsonPath) : '';
  const setupFunction = buildSetupFunction(setup);

  // Emitted as JSON rather than a template: the per-endpoint keys carry a user-supplied name, and
  // splicing those into source by hand is how a stray quote becomes an unparseable script.
  const k6Thresholds = {
    http_req_duration: [`p(95)<${p95}`],
    http_req_failed: [`rate<${maxErrorRate}`],
    ...endpointThresholdEntries(flows, { maxErrorRate })
  };

  return `${imports}
${dataInit}
${helpers}${failureCapture}export const options = {
  scenarios: ${JSON.stringify(scenarios)},
  thresholds: ${JSON.stringify(k6Thresholds)}
};

${setupFunction}${functions}
`;
};

module.exports = {
  buildK6FlowScript,
  allocateVusByWeight,
  scenarioKeyForFlow,
  nameTagFor,
  EXTRACT_SOURCES,
  DEFAULT_EXTRACT_SOURCE
};
