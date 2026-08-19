// The identifier the generated script binds one data-file row to, per iteration.
const ROW_VAR = '__row';

const toJsLiteral = (value) => JSON.stringify(value ?? null);

/**
 * Segments are `{ literal }` (request-authored text), `{ varName }` (a raw JS identifier holding
 * an earlier step's extracted value), or `{ dataColumn }` (a column of the current data-file row)
 * — see bruno-app's buildTemplateSegments. Concatenating them with `+` keeps every literal byte
 * and every column name behind JSON.stringify's escaping, so nothing a user typed into a request
 * is ever spliced into the generated script as unescaped JS source.
 */
const segmentsToJsExpression = (segments) => {
  if (!segments || !segments.length) return '\'\'';
  return segments
    .map((s) => {
      if ('varName' in s) return s.varName;
      if ('dataColumn' in s) return `${ROW_VAR}[${toJsLiteral(s.dataColumn)}]`;
      return toJsLiteral(s.literal);
    })
    .join(' + ');
};

const segmentsUseDataColumn = (segments) => (segments || []).some((s) => 'dataColumn' in s);

/**
 * A `{{column}}` token compiles to a lookup on the row binding, which only exists when a data
 * source is attached. Catching the mismatch here turns what would be a `__row is not defined`
 * ReferenceError inside k6 into an error naming the column that lost its data file.
 */
const assertDataSourceForColumns = (allSegments, dataSource) => {
  if (dataSource) return;
  const orphaned = allSegments.flat().find((s) => s && 'dataColumn' in s);
  if (orphaned) {
    throw new Error(
      `The request references "{{${orphaned.dataColumn}}}" from a data file, but no data file is loaded. Load the data file again or remove the reference.`
    );
  }
};

const ROW_PICKERS = {
  // Each VU keeps one row for its whole life — the right shape for a login pool, where a VU
  // should behave like one persistent user rather than a new identity every iteration.
  'unique-per-vu': `DATA[(__VU - 1) % DATA.length]`,
  // Walks the pool, offset by VU so concurrent VUs aren't all on the same row at the same time.
  'sequential': `DATA[(__VU - 1 + __ITER) % DATA.length]`,
  'random': `DATA[Math.floor(Math.random() * DATA.length)]`
};

const DEFAULT_ROW_MODE = 'sequential';

/**
 * The init-context lines that load the row pool. k6 reads the file once per instance and
 * `SharedArray` keeps a single copy in memory across all VUs, so a large pool doesn't multiply
 * by VU count. `open()` is only callable from the init context, hence the module-level binding.
 */
const buildDataSourceInit = (dataJsonPath) =>
  `import { SharedArray } from 'k6/data';\n\nconst DATA = new SharedArray('perf-data', function () {\n  return JSON.parse(open(${toJsLiteral(dataJsonPath)}));\n});\n`;

const buildRowBinding = (mode) => `  const ${ROW_VAR} = ${ROW_PICKERS[mode] || ROW_PICKERS[DEFAULT_ROW_MODE]};`;

module.exports = {
  ROW_VAR,
  DEFAULT_ROW_MODE,
  toJsLiteral,
  segmentsToJsExpression,
  segmentsUseDataColumn,
  assertDataSourceForColumns,
  buildDataSourceInit,
  buildRowBinding
};
