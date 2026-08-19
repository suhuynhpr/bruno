const TOKEN_PATTERN = /\{\{\s*([\w.$-]+)\s*\}\}/g;

/**
 * Splits a raw string containing `{{var}}` tokens into a sequence of literal / variable
 * segments, so a later step's k6 script can reference a prior step's extracted value
 * (`{ varName }`) without ever concatenating raw user text into generated JS source —
 * only `{ literal }` segments carry request-authored bytes, and the script builder
 * escapes those through `JSON.stringify`, never string interpolation.
 *
 * `extractVarNames` are resolved to a variable reference and `dataColumnNames` to a lookup on
 * the current data-file row; both are only known once the script is running. Every other
 * `{{token}}` is resolved immediately against `staticVars` (collection/environment/runtime
 * variables), since those values are already known before the test starts. An unresolvable token
 * that is neither a declared extract var nor a data column is left as literal text, matching how
 * Bruno already displays an unresolved `{{var}}` verbatim elsewhere.
 */
const buildTemplateSegments = (
  raw,
  staticVars = {},
  extractVarNames = new Set(),
  dataColumnNames = new Set()
) => {
  if (raw === null || raw === undefined) return [];
  const source = String(raw);
  const segments = [];
  let lastIndex = 0;
  let match;

  TOKEN_PATTERN.lastIndex = 0;
  while ((match = TOKEN_PATTERN.exec(source))) {
    const [fullMatch, name] = match;
    if (match.index > lastIndex) {
      segments.push({ literal: source.slice(lastIndex, match.index) });
    }

    if (extractVarNames.has(name)) {
      segments.push({ varName: name });
    } else if (dataColumnNames.has(name)) {
      segments.push({ dataColumn: name });
    } else {
      const value = staticVars[name];
      segments.push({ literal: value !== undefined ? String(value) : fullMatch });
    }

    lastIndex = match.index + fullMatch.length;
  }

  if (lastIndex < source.length) {
    segments.push({ literal: source.slice(lastIndex) });
  }

  return segments;
};

/** Segments containing no variable reference are equivalent to a single resolved string. */
const isStaticSegments = (segments) => segments.every((s) => 'literal' in s);

const joinStaticSegments = (segments) => segments.map((s) => s.literal).join('');

module.exports = { buildTemplateSegments, isStaticSegments, joinStaticSegments };
