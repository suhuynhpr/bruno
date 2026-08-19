import { get, omit } from 'lodash';
import { getAllVariables } from 'utils/collections/index';
import { findStepItem } from './findStepItem';
import { resolveInheritedAuth } from 'utils/auth/index';
import { resolveInterpolatedRequest } from './buildK6Request';
import { buildTemplateSegments } from '@usebruno/perf';

const SUPPORTED_STEP_TYPES = ['http-request', 'ws-request'];

// WS auth is resolved into a static header exactly like the HTTP path; the same runtime-signing
// modes are unsupported here for the same reason (no static value to precompute), and OAuth2 is
// left out of the WS path for now since it isn't exercised by the WS request schema's auth flows.
const WS_UNSUPPORTED_AUTH_MODES = ['digest', 'ntlm', 'oauth1', 'awsv4', 'wsse', 'oauth2', 'akamai-edgegrid'];

const hasCustomPostResponseScript = (item) => {
  const script = item.draft ? get(item, 'draft.request.script.res') : get(item, 'request.script.res');
  return Boolean(script && script.trim());
};

// Both extract vars and data columns are only known while the script runs, so buildHar must leave
// their `{{name}}` tokens intact and buildTemplateSegments splits them back out afterwards.
const deferredNames = (extractVarNames, dataColumnNames) => new Set([...extractVarNames, ...dataColumnNames]);

const toSegmentedHeaders = (headers, staticVars, extractVarNames, dataColumnNames) =>
  headers.map((header) => ({
    name: header.name,
    segments: buildTemplateSegments(header.value, staticVars, extractVarNames, dataColumnNames)
  }));

const resolveAuthHeaderForWs = (auth) => {
  if (!auth || !auth.mode || auth.mode === 'none') return null;

  switch (auth.mode) {
    case 'basic': {
      const token = Buffer.from(`${auth.basic?.username || ''}:${auth.basic?.password || ''}`).toString('base64');
      return { name: 'Authorization', value: `Basic ${token}` };
    }
    case 'bearer':
      return { name: 'Authorization', value: `Bearer ${auth.bearer?.token || ''}` };
    case 'apikey':
      return auth.apikey?.placement === 'header' || !auth.apikey?.placement
        ? { name: auth.apikey?.key, value: auth.apikey?.value }
        : null;
    default:
      return null;
  }
};

const resolveWsStep = ({ item, collection, extractVarNames, dataColumnNames }) => {
  const excludedVarNames = deferredNames(extractVarNames, dataColumnNames);
  const request = item.draft ? get(item, 'draft.request') : get(item, 'request');
  const resolvedRequest = resolveInheritedAuth(item, collection);
  const effectiveAuth = resolvedRequest.auth;

  if (effectiveAuth?.mode && WS_UNSUPPORTED_AUTH_MODES.includes(effectiveAuth.mode)) {
    throw new Error(`Perf Test Flows doesn't support "${effectiveAuth.mode}" authentication on a WebSocket step yet.`);
  }

  const allVariables = getAllVariables(collection, item);
  const variables = excludedVarNames.size ? omit(allVariables, [...excludedVarNames]) : allVariables;

  const declaredHeaders = (request?.headers || []).filter((h) => h.enabled !== false && h.name);
  const authHeader = resolveAuthHeaderForWs(effectiveAuth);
  const headers = authHeader ? [...declaredHeaders, authHeader] : declaredHeaders;

  const messages = (request?.body?.ws || []).filter((m) => m.content && m.content.length);

  return {
    kind: 'ws',
    urlSegments: buildTemplateSegments(request?.url, variables, extractVarNames, dataColumnNames),
    headerSegments: toSegmentedHeaders(headers, variables, extractVarNames, dataColumnNames),
    messageSegments: messages.map((m) => buildTemplateSegments(m.content, variables, extractVarNames, dataColumnNames))
  };
};

const resolveHttpStep = async ({ item, collection, extractVarNames, dataColumnNames }) => {
  const resolved = await resolveInterpolatedRequest({
    item,
    collection,
    excludedVarNames: deferredNames(extractVarNames, dataColumnNames)
  });

  return {
    kind: 'http',
    method: resolved.method,
    urlSegments: buildTemplateSegments(resolved.url, {}, extractVarNames, dataColumnNames),
    headerSegments: toSegmentedHeaders(resolved.headers, {}, extractVarNames, dataColumnNames),
    bodyTextSegments:
      resolved.bodyText !== null ? buildTemplateSegments(resolved.bodyText, {}, extractVarNames, dataColumnNames) : null
  };
};

/**
 * Resolves the once-per-run setup steps. Same resolution as a flow's steps, minus the weighting and
 * limits a flow carries: setup is scaffolding for the run, not part of what it measures.
 */
export const buildK6SetupRequest = async ({ setup, collection }) => {
  const steps = [];
  const extractVarNames = new Set();

  for (const step of setup?.steps || []) {
    const item = findStepItem(collection, step);
    if (!item) {
      throw new Error('The setup step\'s request no longer exists — it may have been deleted.');
    }
    if (!SUPPORTED_STEP_TYPES.includes(item.type)) {
      throw new Error(`Perf Test Flows doesn't support "${item.type}" requests as a setup step ("${item.name}").`);
    }

    const resolvedStep = item.type === 'ws-request'
      ? resolveWsStep({ item, collection, extractVarNames, dataColumnNames: new Set() })
      : await resolveHttpStep({ item, collection, extractVarNames, dataColumnNames: new Set() });

    steps.push({ ...resolvedStep, name: item.name, extractVars: step.extractVars || [] });

    for (const extractVar of step.extractVars || []) {
      extractVarNames.add(extractVar.name);
    }
  }

  return { steps };
};

/** The names the setup phase makes available to every flow. */
export const setupVarNamesOf = (setup) =>
  (setup?.steps || []).flatMap((step) => (step.extractVars || []).map((extractVar) => extractVar.name));

/**
 * Resolves every step of a flow (a sequential list of Bruno requests run in one VU iteration)
 * into a segment-templated form the k6 flow script builder can turn into JS: step 1 resolves
 * exactly like a standalone Perf Test request; step 2+ additionally treats any `{{name}}` token
 * matching a prior step's declared `extractVars` as a runtime reference to that step's response,
 * rather than resolving it as a collection/environment variable. A `{{name}}` matching a data-file
 * column is likewise deferred, resolving to that column of the row the VU draws for the iteration.
 */
export const buildK6FlowRequest = async ({ flow, collection, dataColumns = [], setupVarNames = [] }) => {
  const dataColumnNames = new Set(dataColumns);
  // Seeded with the setup phase's captures: those are bound at runtime from setup's return value, so
  // a `{{token}}` referring to one must be left in the template rather than resolved now. Resolving
  // it here would substitute whatever the environment happens to hold — usually nothing.
  const extractVarNames = new Set(setupVarNames);
  const steps = [];

  for (const step of flow.steps) {
    const item = findStepItem(collection, step);
    if (!item) {
      throw new Error(`Perf Test Flows couldn't find a request for one of the steps in flow "${flow.name}" — it may have been deleted.`);
    }

    if (!SUPPORTED_STEP_TYPES.includes(item.type)) {
      throw new Error(
        `Perf Test Flows doesn't support "${item.type}" requests yet ("${item.name}" in flow "${flow.name}"). Supported: HTTP and WebSocket requests.`
      );
    }

    if (hasCustomPostResponseScript(item)) {
      throw new Error(
        `Perf Test Flows doesn't support requests with a custom post-response script yet ("${item.name}" in flow "${flow.name}"). Extract values with the Vars tab's property-path capture instead.`
      );
    }

    const resolvedStep = item.type === 'ws-request'
      ? resolveWsStep({ item, collection, extractVarNames, dataColumnNames })
      : await resolveHttpStep({ item, collection, extractVarNames, dataColumnNames });

    // The request's own name becomes k6's `name` tag, so every per-endpoint number groups by the
    // step the reader sees in the editor rather than by each iteration's resolved URL — and the
    // step's own limits and assertions are scoped to that same tag. bruno-cli's resolveFlows must
    // attach all three identically, or a limit is enforced against an endpoint named differently in CI.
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

  return { uid: flow.uid, name: flow.name, weightPercent: flow.weightPercent, steps };
};
