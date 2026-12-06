import { describe, expect, it } from 'vitest';
import {
  buildHistory,
  DEFAULT_HISTORY_OPTIONS,
  guessMode,
  type HistoryFile,
  type HistoryHit,
  type HistoryOptions,
} from './history.ts';
import { dateInName, detectTimestampFormat, parseTimestamp } from './timestamp.ts';

const file = (path: string, extra: Partial<HistoryFile> = {}): HistoryFile => ({
  path,
  modified: 0,
  firstTimestamp: null,
  scanned: true,
  ...extra,
});

const hit = (fileIndex: number, fields: Record<string, string>, line = 2): HistoryHit => ({
  file: fileIndex,
  line,
  fields,
});

const options = (extra: Partial<HistoryOptions> = {}): HistoryOptions => ({ ...DEFAULT_HISTORY_OPTIONS, ...extra });

/** Versions as `kind[from-to] field:old>new ...`. */
const brief = (history: ReturnType<typeof buildHistory>) =>
  history.versions.map(
    (version) =>
      `${version.kind}[${version.from}-${version.to}]` +
      version.changes.map((change) => ` ${change.field}:${change.old ?? '∅'}>${change.new ?? '∅'}`).join(''),
  );

describe('buildHistory (snapshots)', () => {
  const files = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'].map((name) => file(`${name}.csv`));
  const article = (price: string, stock = '40') => ({ sku: '4711', price, stock });

  it('merges equal snapshots into versions and shows what changed, when it went and when it came back', () => {
    const history = buildHistory(
      files,
      [
        hit(1, article('12.50')),
        hit(2, article('12.50')),
        hit(3, article('13.00', '0')),
        // d5 (index 4): absent
        hit(5, article('13.00', '0')),
        hit(6, article('13.50', '0')),
      ],
      options(),
    );
    expect(brief(history)).toEqual([
      'absent[0-0]',
      'first[1-2]',
      'changed[3-3] price:12.50>13.00 stock:40>0',
      'removed[4-4]',
      'back[5-5]',
      'changed[6-6] price:13.00>13.50',
    ]);
    expect(history.fields).toEqual(['sku', 'price', 'stock']);
  });

  it('says nothing about files that failed, and reports files with the record twice', () => {
    const failed = files.map((entry, index) => (index === 1 ? { ...entry, scanned: false } : entry));
    const history = buildHistory(
      failed,
      [hit(0, article('1')), hit(2, article('1')), hit(2, article('2'), 9)],
      options(),
    );
    expect(brief(history)).toEqual(['first[0-1]', 'changed[2-2] price:1>2', 'removed[3-6]']);
    expect(history.duplicateFiles).toBe(1);
  });

  it('orders files by name, modification date or the timestamp of their first record', () => {
    const dated = [
      file('a.csv', { modified: 30, firstTimestamp: '02.01.2026' }),
      file('b.csv', { modified: 10, firstTimestamp: '03.01.2026' }),
      file('c.csv', { modified: 20, firstTimestamp: '01.01.2026' }),
    ];
    const hits = [hit(0, { k: 'a' }), hit(1, { k: 'b' }), hit(2, { k: 'c' })];
    const order = (fileOrder: HistoryOptions['fileOrder']) =>
      buildHistory(dated, hits, options({ fileOrder, timestampField: 'at' })).observations.map((o) => o.file);
    expect(order('name')).toEqual([0, 1, 2]);
    expect(order('modified')).toEqual([1, 2, 0]);
    expect(order('first-record')).toEqual([2, 0, 1]);
  });

  it('orders files by the date in their name, those without one last', () => {
    const named = [file('in/b.csv'), file('in/export 14.03.2026.csv'), file('in/export_2026-02-01.csv')];
    const history = buildHistory(named, [hit(0, { k: 'a' })], options({ fileOrder: 'date-in-name' }));
    expect(history.fileOrder).toEqual([2, 1, 0]);
    expect(history.observations.map((o) => o.file)).toEqual([2, 1, 0]);
  });

  it('orders files as arranged by hand, files missing from the order after it', () => {
    const four = files.slice(0, 4);
    const hits = [hit(0, { k: '1' }), hit(1, { k: '2' }), hit(2, { k: '3' }), hit(3, { k: '4' })];
    const arranged = (customOrder: number[]) =>
      buildHistory(four, hits, options({ fileOrder: 'custom', customOrder })).observations.map((o) => o.file);
    expect(arranged([3, 1])).toEqual([3, 1, 0, 2]);
    // out of range or repeated: left out
    expect(arranged([2, 9, 2, -1, 0])).toEqual([2, 0, 1, 3]);
    // only for `custom`
    expect(
      buildHistory(four, hits, options({ fileOrder: 'name', customOrder: [3, 2] })).observations.map((o) => o.file),
    ).toEqual([0, 1, 2, 3]);
  });

  it('ignores chosen fields, the timestamp field, spaces and (if asked) case', () => {
    const hits = [
      hit(0, { sku: '1', name: 'Mug', exported: 'x', at: '2026-01-01' }),
      hit(1, { sku: '1', name: ' Mug ', exported: 'y', at: '2026-01-02' }),
      hit(2, { sku: '1', name: 'MUG', exported: 'z', at: '2026-01-03' }),
    ];
    const three = files.slice(0, 3);
    expect(brief(buildHistory(three, hits, options({ timestampField: 'at', ignoredFields: ['exported'] })))).toEqual([
      'first[0-1]',
      // against the version's first record
      'changed[2-2] name:Mug>MUG',
    ]);
    expect(
      brief(
        buildHistory(three, hits, options({ timestampField: 'at', ignoredFields: ['exported'], ignoreCase: true })),
      ),
    ).toEqual(['first[0-2]']);
    expect(brief(buildHistory(three, hits, options({ timestampField: 'at', trim: false })))[1]).toBe(
      'changed[1-1] name:Mug> Mug  exported:x>y',
    );
  });

  it('lists fields that appear or disappear', () => {
    const history = buildHistory(
      files.slice(0, 2),
      [hit(0, { sku: '1', a: 'x' }), hit(1, { sku: '1', b: 'y' })],
      options(),
    );
    expect(history.versions[1]?.changes).toEqual([
      { field: 'a', kind: 'removed', old: 'x', new: null },
      { field: 'b', kind: 'added', old: null, new: 'y' },
    ]);
  });
});

describe('buildHistory (change log)', () => {
  it('orders records by their timestamp, those without one last, and merges repeats', () => {
    const files = [file('log1.csv'), file('log2.csv')];
    const hits = [
      hit(1, { k: '1', v: 'c', at: '2026-01-03T10:00:00Z' }, 2),
      hit(0, { k: '1', v: 'a', at: '2026-01-01T10:00:00Z' }, 5),
      hit(0, { k: '1', v: 'b', at: '2026-01-02T10:00:00+02:00' }, 7),
      hit(0, { k: '1', v: 'b', at: '2026-01-02T12:00:00Z' }, 9),
      hit(1, { k: '1', v: 'z', at: 'yesterday' }, 4),
    ];
    const history = buildHistory(files, hits, options({ mode: 'log', timestampField: 'at' }));
    expect(history.timestampFormat).toBe('iso');
    expect(history.observations.map((o) => o.fields?.v)).toEqual(['a', 'b', 'b', 'c', 'z']);
    expect(brief(history)).toEqual(['first[0-0]', 'changed[1-2] v:a>b', 'changed[3-3] v:b>c', 'changed[4-4] v:c>z']);
    expect(history.untimed).toBe(1);
  });

  it('without a timestamp field: file order and line', () => {
    const history = buildHistory(
      [file('b.csv'), file('a.csv')],
      [hit(0, { v: '2' }, 3), hit(0, { v: '1' }, 2), hit(1, { v: '3' })],
      options({ mode: 'log' }),
    );
    expect(history.observations.map((o) => o.fields?.v)).toEqual(['1', '2', '3']);
  });

  it('guesses the mode from the hits', () => {
    expect(guessMode([hit(0, {}), hit(1, {})])).toBe('snapshots');
    expect(guessMode([hit(0, {}), hit(0, {})])).toBe('log');
  });
});

describe('timestamps', () => {
  it('parses the usual formats', () => {
    const at = Date.UTC(2026, 2, 14, 8, 30);
    expect(parseTimestamp('2026-03-14T08:30:00Z', 'iso')).toBe(at);
    expect(parseTimestamp('2026-03-14 08:30', 'iso')).toBe(at);
    expect(parseTimestamp('2026-03-14T10:30:00+02:00', 'iso')).toBe(at);
    expect(parseTimestamp('2026-03-14T08:30:00.250Z', 'iso')).toBe(at + 250);
    expect(parseTimestamp('20260314', 'iso')).toBe(Date.UTC(2026, 2, 14));
    expect(parseTimestamp('14.03.2026 08:30', 'german')).toBe(at);
    expect(parseTimestamp('03/14/2026 8:30 AM', 'us')).toBe(at);
    expect(parseTimestamp('03/14/2026 8:30 PM', 'us')).toBe(at + 12 * 3_600_000);
    expect(parseTimestamp(String(at / 1000), 'unix-s')).toBe(at);
    expect(parseTimestamp(String(at), 'unix-ms')).toBe(at);
    expect(parseTimestamp('2026-02-31', 'iso')).toBeNull();
    expect(parseTimestamp('soon', 'iso')).toBeNull();
  });

  it('detects the format the values are written in', () => {
    expect(detectTimestampFormat(['2026-01-02', '2026-01-03T10:00:00Z'])).toBe('iso');
    expect(detectTimestampFormat(['13.01.2026', '01.02.2026'])).toBe('german');
    expect(detectTimestampFormat(['12/31/2026', '01/02/2026'])).toBe('us');
    expect(detectTimestampFormat(['1767225600', '1767312000'])).toBe('unix-s');
    expect(detectTimestampFormat(['soon', 'later'])).toBeNull();
  });

  it('finds dates in file names', () => {
    expect(dateInName('export_2026-03-14.csv')).toBe('2026-03-14');
    expect(dateInName('20260314_full.csv.gz')).toBe('2026-03-14');
    expect(dateInName('Bestand 14.03.2026.csv')).toBe('2026-03-14');
    expect(dateInName('export_9.csv')).toBeNull();
  });
});
