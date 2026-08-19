const { parseDataFileContent } = require('./dataFile');

describe('parseDataFileContent - csv', () => {
  it('reads the header row as columns and the rest as rows', () => {
    const { columns, rows } = parseDataFileContent('username,password\nalice,pw1\nbob,pw2', '.csv');

    expect(columns).toEqual(['username', 'password']);
    expect(rows).toEqual([
      { username: 'alice', password: 'pw1' },
      { username: 'bob', password: 'pw2' }
    ]);
  });

  it('handles CRLF line endings without leaking a trailing carriage return', () => {
    const { rows } = parseDataFileContent('username,password\r\nalice,pw1\r\n', '.csv');

    expect(rows).toEqual([{ username: 'alice', password: 'pw1' }]);
  });

  it('honours quoted fields containing commas, newlines-free quotes, and escaped quotes', () => {
    const { rows } = parseDataFileContent('name,note\n"Doe, Jane","said ""hi"""', '.csv');

    expect(rows).toEqual([{ name: 'Doe, Jane', note: 'said "hi"' }]);
  });

  it('fills missing trailing fields with an empty string', () => {
    const { rows } = parseDataFileContent('a,b,c\n1,2', '.csv');

    expect(rows).toEqual([{ a: '1', b: '2', c: '' }]);
  });

  it('skips blank lines', () => {
    const { rows } = parseDataFileContent('a\n1\n\n2\n', '.csv');

    expect(rows).toEqual([{ a: '1' }, { a: '2' }]);
  });

  it('rejects an empty column name in the header', () => {
    expect(() => parseDataFileContent('a,,c\n1,2,3', '.csv')).toThrow(/empty column name/i);
  });

  it('rejects a header with no data rows', () => {
    expect(() => parseDataFileContent('a,b', '.csv')).toThrow(/no data rows/i);
  });

  it('rejects an empty file', () => {
    expect(() => parseDataFileContent('   ', '.csv')).toThrow(/empty/i);
  });
});

describe('parseDataFileContent - json', () => {
  it('reads an array of objects', () => {
    const { columns, rows } = parseDataFileContent('[{"id":1,"name":"a"},{"id":2,"name":"b"}]', '.json');

    expect(columns).toEqual(['id', 'name']);
    expect(rows).toEqual([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' }
    ]);
  });

  it('unions columns across sparse rows and defaults missing values to an empty string', () => {
    const { columns, rows } = parseDataFileContent('[{"a":1},{"b":2}]', '.json');

    expect(columns).toEqual(['a', 'b']);
    expect(rows).toEqual([
      { a: 1, b: '' },
      { a: '', b: 2 }
    ]);
  });

  it('rejects malformed JSON with the parser message', () => {
    expect(() => parseDataFileContent('[{', '.json')).toThrow(/not valid JSON/i);
  });

  it('rejects a JSON object that is not an array of rows', () => {
    expect(() => parseDataFileContent('{"a":1}', '.json')).toThrow(/array of objects/i);
  });

  it('rejects an array of non-objects', () => {
    expect(() => parseDataFileContent('[1,2,3]', '.json')).toThrow(/array of objects/i);
  });

  it('rejects an empty array', () => {
    expect(() => parseDataFileContent('[]', '.json')).toThrow(/empty/i);
  });
});
