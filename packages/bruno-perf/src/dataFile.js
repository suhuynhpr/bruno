/**
 * Splits one CSV line into fields, honouring RFC 4180 double-quoting (`""` is a literal quote
 * inside a quoted field). Written by hand rather than pulled from a dependency because the whole
 * grammar is this one function, and the parse has to stay usable in the Electron main process
 * without adding a runtime dep.
 */
const splitCsvLine = (line) => {
  const fields = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      fields.push(field);
      field = '';
    } else {
      field += char;
    }
  }

  fields.push(field);
  return fields;
};

// CRLF-aware: data files are routinely authored on Windows or exported from Excel, and splitting
// on '\n' alone leaves a trailing '\r' inside every last column value.
const splitLines = (text) => text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '');

const parseCsv = (text) => {
  const lines = splitLines(text);
  if (!lines.length) throw new Error('Data file is empty.');

  const columns = splitCsvLine(lines[0]).map((name) => name.trim());
  if (columns.some((name) => name === '')) {
    throw new Error('Data file has an empty column name in its header row.');
  }

  const rows = lines.slice(1).map((line) => {
    const fields = splitCsvLine(line);
    return columns.reduce((row, name, index) => {
      row[name] = fields[index] ?? '';
      return row;
    }, {});
  });

  return { columns, rows };
};

const parseJson = (text) => {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Data file is not valid JSON: ${error.message}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Data file must contain a JSON array of objects, one per row.');
  }
  if (!parsed.length) throw new Error('Data file is empty.');
  if (parsed.some((row) => row === null || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error('Data file must contain a JSON array of objects, one per row.');
  }

  // Columns are the union across rows, not just the first row's keys, so a sparse pool still
  // exposes every name a request can reference. Missing values read as '' at run time.
  const columns = [...new Set(parsed.flatMap((row) => Object.keys(row)))];
  const rows = parsed.map((row) =>
    columns.reduce((normalized, name) => {
      normalized[name] = row[name] ?? '';
      return normalized;
    }, {})
  );

  return { columns, rows };
};

const parseDataFileContent = (text, extension) => {
  const { columns, rows } = extension === '.json' ? parseJson(text) : parseCsv(text);
  if (!rows.length) throw new Error('Data file has a header but no data rows.');
  return { columns, rows };
};

module.exports = { parseDataFileContent };
