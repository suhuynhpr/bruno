import { get, omit } from 'lodash';
import { buildHar } from '@usebruno/common';
import { getAllVariables } from 'utils/collections/index';
import { resolveInheritedAuth } from 'utils/auth/index';
import { interpolateUrl, interpolateUrlPathParams } from 'utils/url/index';
import { buildTemplateSegments } from '@usebruno/perf';

// These auth modes sign the request at send time (HMAC over method/url/body/timestamp/nonce),
// so there is no static header value buildHar (or a static k6 script) can precompute and replay.
export const UNSUPPORTED_AUTH_MODES = ['digest', 'ntlm', 'oauth1', 'awsv4', 'wsse'];

// Multipart bodies need real multipart/form-data encoding (boundaries, file reads) that k6's own
// http.file() API would have to construct; file bodies need the file read into the script itself.
// Both are real features, not something to silently drop to an empty body.
export const UNSUPPORTED_BODY_MODES = ['multipartForm', 'file'];

/**
 * Resolves one Bruno request (variables, inherited auth, body) into the {method, url, headers,
 * bodyText} shape a k6 script can be generated from — the same resolution `buildHar` already
 * performs for Generate Code snippets.
 *
 * `excludedVarNames` are names buildHar must leave unresolved (as a literal `{{name}}` token) in
 * its output — used by flow steps that reference a value extracted from an earlier step's
 * response, which isn't known until that step runs inside k6.
 */
export const resolveInterpolatedRequest = async ({ item, collection, excludedVarNames = new Set() }) => {
  const request = item.draft ? get(item, 'draft.request') : get(item, 'request');
  const resolvedRequest = resolveInheritedAuth(item, collection);
  const effectiveAuth = resolvedRequest.auth;

  if (effectiveAuth?.mode && UNSUPPORTED_AUTH_MODES.includes(effectiveAuth.mode)) {
    throw new Error(
      `Perf Test doesn't support "${effectiveAuth.mode}" authentication yet — it requires runtime request signing that a static k6 script can't replay. Supported: none, basic, bearer, API key, OAuth2 (with a token already fetched), and Akamai EdgeGrid.`
    );
  }

  if (request?.body?.mode && UNSUPPORTED_BODY_MODES.includes(request.body.mode)) {
    throw new Error(`Perf Test doesn't support "${request.body.mode}" request bodies yet.`);
  }

  const allVariables = getAllVariables(collection, item);
  const variables = excludedVarNames.size ? omit(allVariables, [...excludedVarNames]) : allVariables;
  const settings = item.draft ? get(item, 'draft.settings') : get(item, 'settings');

  // buildHar deliberately does not resolve `{{var}}` / `:pathParam` in the URL — that's the
  // caller's responsibility (see snippet-generator.js, which does the same two-step resolution).
  const interpolatedUrl = interpolateUrlPathParams(
    interpolateUrl({ url: request?.url, variables }) || '',
    request?.pathParams,
    variables,
    { raw: true }
  );

  const { har, encodedUrl, unhash } = await buildHar({
    request: {
      method: request?.method,
      url: interpolatedUrl,
      params: request?.params,
      pathParams: request?.pathParams,
      headers: request?.headers,
      body: request?.body,
      auth: effectiveAuth,
      settings
    },
    variables,
    shouldInterpolate: true,
    oauth2Credentials: collection?.oauth2Credentials,
    collectionUid: collection?.uid
  });

  // A `{{name}}` left unresolved on purpose (an excluded flow-step var) still gets hashed by
  // buildHar's URL-parsing pipeline for safety; unhash restores it to literal `{{name}}` text so
  // the caller can split it back out as a template segment. A no-op when nothing was excluded.
  return {
    method: har.method,
    url: unhash(encodedUrl),
    headers: har.headers,
    bodyText: har.postData?.text ?? null
  };
};

/**
 * The standalone Perf Test's request, in the same segment-templated shape a flow step uses, so a
 * `{{name}}` matching a data-file column resolves per iteration from the row that VU drew instead
 * of being frozen to one value when the script is generated.
 */
export const buildK6Request = async ({ item, collection, dataColumns = [] }) => {
  const dataColumnNames = new Set(dataColumns);
  const resolved = await resolveInterpolatedRequest({ item, collection, excludedVarNames: dataColumnNames });

  return {
    method: resolved.method,
    // Becomes k6's `name` tag, which otherwise defaults to the URL and fragments per-endpoint
    // grouping across every data-file row.
    name: item.name,
    urlSegments: buildTemplateSegments(resolved.url, {}, new Set(), dataColumnNames),
    headerSegments: resolved.headers.map((header) => ({
      name: header.name,
      segments: buildTemplateSegments(header.value, {}, new Set(), dataColumnNames)
    })),
    bodyTextSegments:
      resolved.bodyText !== null ? buildTemplateSegments(resolved.bodyText, {}, new Set(), dataColumnNames) : null
  };
};
