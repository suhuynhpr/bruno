const fs = require('fs');
const path = require('path');
const { buildTemplateSegments, compareRuns, isComparableTo } = require('@usebruno/perf');
const prepareRequest = require('../runner/prepare-request');
const interpolateVars = require('../runner/interpolate-vars');
const { findItemInCollection } = require('./collection');

const SUPPORTED_STEP_TYPES = ['http-request'];

const readPerfFlowFile = (filePath) => {
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Perf test file not found: ${resolvedPath}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  } catch (error) {
    throw new Error(`${resolvedPath} is not valid JSON: ${error.message}`);
  }

  if (!Array.isArray(parsed.flows) || !parsed.flows.length) {
    throw new Error(`${resolvedPath} defines no flows — create the test in the app first.`);
  }

  return { flows: parsed.flows, setup: parsed.setup, config: parsed.config || {} };
};

/**
 * An extract var or data-file column frequently shares its name with an environment variable —
 * `workflow_id` is both the value a flow captures from step 1 and a placeholder in the environment.
 * Interpolating it here would substitute the environment's value and destroy the `{{token}}` before
 * it can be deferred to runtime, so the deferred names are withheld from interpolation. The app
 * does the same via `resolveInterpolatedRequest`'s `excludedVarNames`; diverging here would make a
 * flow behave differently in CI than in the app.
 */
const withoutDeferred = (variables, deferred) => {
  if (!deferred.size || !variables) return variables;
  return Object.fromEntries(Object.entries(variables).filter(([name]) => !deferred.has(name)));
};

/**
 * Resolves one flow step into the segment-templated shape the k6 script builder consumes.
 *
 * The CLI reuses its own `prepareRequest` + `interpolateVars` pipeline rather than the app's, so a
 * request resolves exactly the way `bru run` would resolve it — same auth merging, same variable
 * precedence. Only the final `{method, url, headers, body}` shape is shared with the app.
 */
const resolveStepRequest = async ({ item, collection, envVariables, runtimeVariables, processEnvVars, deferredNames }) => {
  const request = await prepareRequest(item, collection);
  const deferred = new Set([...deferredNames.extractVarNames, ...deferredNames.dataColumnNames]);
  interpolateVars(
    request,
    withoutDeferred(envVariables, deferred),
    withoutDeferred(runtimeVariables, deferred),
    withoutDeferred(processEnvVars, deferred)
  );

  const headers = Object.entries(request.headers || {})
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([name, value]) => ({ name, value: String(value) }));

  const bodyText = typeof request.data === 'string' ? request.data : request.data ? JSON.stringify(request.data) : null;

  return {
    kind: 'http',
    method: request.method,
    urlSegments: buildTemplateSegments(request.url, {}, deferredNames.extractVarNames, deferredNames.dataColumnNames),
    headerSegments: headers.map((header) => ({
      name: header.name,
      segments: buildTemplateSegments(header.value, {}, deferredNames.extractVarNames, deferredNames.dataColumnNames)
    })),
    bodyTextSegments:
      bodyText === null
        ? null
        : buildTemplateSegments(bodyText, {}, deferredNames.extractVarNames, deferredNames.dataColumnNames)
  };
};

/** The names the setup phase makes available to every flow. */
const setupVarNamesOf = (setup) =>
  (setup?.steps || []).flatMap((step) => (step.extractVars || []).map((extractVar) => extractVar.name));

/**
 * Resolves the once-per-run setup steps. Mirrors bruno-app's buildK6SetupRequest: same resolution as
 * a flow's steps, and no data columns, because setup runs before any virtual user has a row.
 */
const resolveSetup = async ({ setup, collection, envVariables, runtimeVariables, processEnvVars }) => {
  const steps = [];
  const extractVarNames = new Set();

  for (const step of setup?.steps || []) {
    const item = findStepItem(collection, step);
    if (!item) {
      throw new Error(
        `Couldn't find the request "${step.itemName}" used by the setup step. It may have been moved or deleted.`
      );
    }
    if (!SUPPORTED_STEP_TYPES.includes(item.type)) {
      throw new Error(`bru perf doesn't support "${item.type}" requests as a setup step ("${item.name}").`);
    }

    const resolvedStep = await resolveStepRequest({
      item,
      collection,
      envVariables,
      runtimeVariables,
      processEnvVars,
      deferredNames: { extractVarNames, dataColumnNames: new Set() }
    });
    steps.push({ ...resolvedStep, name: item.name, extractVars: step.extractVars || [] });

    for (const extractVar of step.extractVars || []) {
      extractVarNames.add(extractVar.name);
    }
  }

  return { steps };
};

/** Resolves every flow's steps, threading each step's extract vars forward to the ones after it. */
const resolveFlows = async ({ flows, collection, envVariables, runtimeVariables, processEnvVars, dataColumns = [], setupVarNames = [] }) => {
  const dataColumnNames = new Set(dataColumns);
  const resolved = [];

  for (const flow of flows) {
    // Seeded with the setup captures so a `{{token}}` naming one is left for the runtime binding
    // rather than resolved from the environment, which would substitute an empty value.
    const extractVarNames = new Set(setupVarNames);
    const steps = [];

    for (const step of flow.steps) {
      const item = findStepItem(collection, step);
      if (!item) {
        throw new Error(
          `Couldn't find the request "${step.itemName}" used by flow "${flow.name}". It may have been moved or deleted.`
        );
      }
      if (!SUPPORTED_STEP_TYPES.includes(item.type)) {
        throw new Error(`bru perf doesn't support "${item.type}" requests yet ("${item.name}" in flow "${flow.name}").`);
      }

      const resolvedStep = await resolveStepRequest({
        item,
        collection,
        envVariables,
        runtimeVariables,
        processEnvVars,
        deferredNames: { extractVarNames, dataColumnNames }
      });
      // `name`, `thresholds` and `assertions` must match what bruno-app's buildK6FlowRequest
      // attaches: the name becomes k6's endpoint tag and the other two are scoped to it, so a step
      // resolved differently here would enforce a limit against an endpoint the app reports under
      // another name — or drop an assertion the app runs.
      steps.push({
        ...resolvedStep,
        name: item.name,
        thresholds: step.thresholds,
        assertions: step.assertions,
        extractVars: step.extractVars || []
      });

      for (const extractVar of step.extractVars || []) {
        extractVarNames.add(extractVar.name);
      }
    }

    resolved.push({ uid: flow.uid, name: flow.name, weightPercent: flow.weightPercent, steps });
  }

  return resolved;
};

const findItemByName = (collection, name) => {
  if (!name) return null;
  const walk = (items) => {
    for (const item of items || []) {
      if (item.name === name && item.type) return item;
      const found = walk(item.items);
      if (found) return found;
    }
    return null;
  };
  return walk(collection.items);
};

/**
 * A flow step also carries the app's in-memory `itemUid`, which is regenerated every time a
 * collection loads and so means nothing here. `itemPathname` is the reliable reference — tried
 * first as-is for flows recorded before it was made collection-relative, then resolved against this
 * collection's root (see the app's `findStepItem` in bruno-app/src/utils/perfTest/findStepItem.js,
 * which this mirrors) so a flow recorded on a different machine or directory still resolves. The
 * name is a last-resort fallback for flows saved before pathnames were recorded, and is ambiguous
 * when two folders hold a request of the same name.
 */
const findStepItem = (collection, step) => {
  if (step.itemPathname) {
    const byPathname = findItemInCollection(collection, step.itemPathname);
    if (byPathname) return byPathname;

    if (collection?.pathname) {
      const resolved = path.resolve(collection.pathname, step.itemPathname);
      if (resolved !== step.itemPathname) {
        const byResolvedPathname = findItemInCollection(collection, resolved);
        if (byResolvedPathname) return byResolvedPathname;
      }
    }
  }
  return findItemByName(collection, step.itemName);
};

/**
 * This run against a pinned baseline.
 *
 * Comparing each run to the one before it catches a step change and misses a drift — three percent per
 * run is noise ten times over and a third slower by the end. A fixed reference is the only thing that
 * makes that drift a number, which is what a pipeline can gate on.
 *
 * A baseline that measured a different environment is a hard error rather than a skipped check: passing
 * silently would leave a pipeline reporting a green gate that never ran, which is worse than no gate.
 */
const compareToBaseline = ({ baselinePath, current, tolerance }) => {
  const resolvedPath = path.resolve(baselinePath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Baseline file not found: ${resolvedPath}`);
  }

  let baseline;
  try {
    baseline = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  } catch (error) {
    throw new Error(`${resolvedPath} is not valid JSON: ${error.message}`);
  }
  if (!baseline.summary) {
    throw new Error(`${resolvedPath} holds no run summary — point --baseline at a file written by --reporter-json.`);
  }

  if (!isComparableTo(current, baseline)) {
    throw new Error(
      `The baseline in ${resolvedPath} measured a different environment or different hosts than this run, so the difference between them would not describe a regression. Record a new baseline for this environment.`
    );
  }

  // Latency only. A relative tolerance is the right shape for a p95 — "no more than 10% slower" holds
  // whatever the absolute figure is — and the wrong shape for an error rate: a healthy baseline records
  // zero errors, and there is no ratio between zero and anything, so a run going from 0% to 5% would be
  // reported as incomparable and pass the gate. Error rate already has an absolute limit in
  // `maxErrorRate`, which k6 enforces on this run directly, so it is reported here and not gated.
  const p95Delta = compareRuns(current, baseline, 'p95Ms');

  return {
    resolvedPath,
    baseline,
    p95Delta,
    // Percentage points, which is always computable — including from a baseline of zero.
    errorRatePoints: (current.summary.errorRate || 0) - (baseline.summary.errorRate || 0),
    regressed: p95Delta !== null && p95Delta > tolerance
  };
};

module.exports = { readPerfFlowFile, resolveFlows, resolveSetup, setupVarNamesOf, findStepItem, compareToBaseline };
