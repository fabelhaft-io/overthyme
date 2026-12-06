import { describe, expect, it } from 'vitest';
import { buildHistory, DEFAULT_HISTORY_OPTIONS, type HistoryFile } from '../../core/history/history.ts';
import {
  exportBlob,
  exportName,
  recordsTable,
  toCsv,
  versionsJson,
  versionsTable,
  type ExportSource,
} from './export.ts';

const files: HistoryFile[] = ['2026-01-01.csv', '2026-01-02.csv', '2026-01-03.csv'].map((path) => ({
  path,
  firstTimestamp: null,
  scanned: true,
}));

function source(): ExportSource {
  const history = buildHistory(
    files,
    [
      { file: 0, line: 2, fields: { sku: '4711', name: 'Mug, "large"', price: '12.50' } },
      { file: 2, line: 5, fields: { sku: '4711', name: 'Mug, "large"', price: '13.00' } },
    ],
    DEFAULT_HISTORY_OPTIONS,
  );
  return { history, mode: 'snapshots', paths: files.map((file) => file.path), keyField: 'sku', value: '4711' };
}

describe('export', () => {
  it('versions: one row each, with time range, fields and changes', () => {
    const table = versionsTable(source());
    expect(table.columns).toEqual([
      'version',
      'kind',
      'from',
      'to',
      'files',
      'source',
      'sku',
      'name',
      'price',
      'changes',
    ]);
    expect(table.rows.map((row) => [row[1], row[2], row[9]])).toEqual([
      ['first', '2026-01-01', ''],
      ['removed', '2026-01-02', ''],
      ['back', '2026-01-03', 'price: 12.50 -> 13.00'],
    ]);
  });

  it('records: only the ones found, in history order', () => {
    expect(recordsTable(source()).rows).toEqual([
      ['2026-01-01.csv', '2', '4711', 'Mug, "large"', '12.50'],
      ['2026-01-03.csv', '5', '4711', 'Mug, "large"', '13.00'],
    ]);
  });

  it('writes RFC 4180 CSV with a BOM, and JSON', async () => {
    expect(
      toCsv({
        columns: ['a', 'b'],
        rows: [
          ['x, y', 'say "hi"'],
          [' padded', 'line\nbreak'],
        ],
      }),
    ).toBe('a,b\r\n"x, y","say ""hi"""\r\n" padded","line\nbreak"\r\n');
    // formulas stay text in a spreadsheet, numbers stay numbers
    expect(
      toCsv({
        columns: ['=a'],
        rows: [['=HYPERLINK("http://x","y")'], ['+1+2'], ['@SUM(1)'], ['-1.5'], ['+3'], ['- x']],
      }),
    ).toBe(`'=a\r\n"'=HYPERLINK(""http://x"",""y"")"\r\n'+1+2\r\n'@SUM(1)\r\n-1.5\r\n+3\r\n'- x\r\n`);
    const csv = new Uint8Array(await exportBlob(source(), 'records', 'csv').arrayBuffer());
    expect([...csv.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const json = JSON.parse(await exportBlob(source(), 'versions', 'json').text()) as ReturnType<typeof versionsJson>;
    expect(json.key).toEqual({ field: 'sku', value: '4711' });
    expect(json.versions[2]?.changes).toEqual([{ field: 'price', kind: 'changed', old: '12.50', new: '13.00' }]);
  });

  it('names files after the key value', () => {
    expect(exportName('4711', 'versions', 'csv')).toBe('overthyme-4711-versions.csv');
    expect(exportName('a/b: c', 'records', 'json')).toBe('overthyme-a_b_c-records.json');
    expect(exportName('///', 'records', 'json')).toBe('overthyme-record-records.json');
  });
});
