import { describe, expect, it } from 'vitest';
import {
  buildHistory,
  DEFAULT_HISTORY_OPTIONS,
  guessMode,
  guessPeriodEnd,
  type HistoryFile,
  type HistoryHit,
  type HistoryOptions,
} from './history.ts';
import { dateInName, detectTimestampFormat, parseTimestamp } from './timestamp.ts';

const file = (path: string, extra: Partial<HistoryFile> = {}): HistoryFile => ({
  path,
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

  it('puts the files in the order given, files missing from it after it', () => {
    const four = files.slice(0, 4);
    const hits = [hit(0, { k: '1' }), hit(1, { k: '2' }), hit(2, { k: '3' }), hit(3, { k: '4' })];
    const ordered = (fileOrder: number[]) =>
      buildHistory(four, hits, options({ fileOrder })).observations.map((o) => o.file);
    expect(ordered([])).toEqual([0, 1, 2, 3]);
    expect(ordered([3, 1])).toEqual([3, 1, 0, 2]);
    // out of range or repeated: left out
    expect(ordered([2, 9, 2, -1, 0])).toEqual([2, 0, 1, 3]);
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

describe('buildHistory (temporal tables)', () => {
  const at = (day: number) => `2026-01-${String(day).padStart(2, '0')} 08:00:00.0000000`;
  const OPEN = '9999-12-31 23:59:59.9999999';
  const row = (price: string, from: number, to: string, line: number) =>
    hit(0, { id: '7', price, ValidFrom: at(from), ValidTo: to }, line);
  const temporal = (extra: Partial<HistoryOptions> = {}) =>
    options({ mode: 'log', timestampField: 'ValidFrom', periodEndField: 'ValidTo', ...extra });

  it('shows a deletion where a period ends before the next starts, and ignores the period end', () => {
    // the current row first, as FOR SYSTEM_TIME ALL returns them
    const hits = [
      row('3', 20, OPEN, 2),
      row('1', 1, at(5), 3),
      // an update that changed nothing: same values, a new period
      row('1', 5, at(10), 4),
      row('2', 10, at(12), 5),
      // deleted on the 12th, inserted again on the 20th
    ];
    expect(brief(buildHistory([file('t.csv')], hits, temporal()))).toEqual([
      'first[0-1]',
      'changed[2-2] price:1>2',
      'removed[3-3]',
      'back[4-4] price:2>3',
    ]);
    const history = buildHistory([file('t.csv')], hits, temporal());
    expect(history.observations[3]?.timestamp).toBe(at(12));
    // without the period end: the gap goes unseen
    expect(brief(buildHistory([file('t.csv')], hits, temporal({ periodEndField: null })))).toEqual([
      'first[0-0]',
      'changed[1-1] ValidTo:2026-01-05 08:00:00.0000000>2026-01-10 08:00:00.0000000',
      'changed[2-2] price:1>2 ValidTo:2026-01-10 08:00:00.0000000>2026-01-12 08:00:00.0000000',
      `changed[3-3] price:2>3 ValidTo:2026-01-12 08:00:00.0000000>${OPEN}`,
    ]);
  });

  it('a record whose last period ended was deleted then; an open or empty end is still valid', () => {
    expect(brief(buildHistory([file('t.csv')], [row('1', 1, at(3), 2)], temporal()))).toEqual([
      'first[0-0]',
      'removed[1-1]',
    ]);
    expect(brief(buildHistory([file('t.csv')], [row('1', 1, '', 2)], temporal()))).toEqual(['first[0-0]']);
    expect(brief(buildHistory([file('t.csv')], [row('1', 1, OPEN, 2)], temporal()))).toEqual(['first[0-0]']);
  });

  it('orders rows less than a millisecond apart, and rows of one transaction, without a false deletion', () => {
    const tick = (fraction: string) => `2026-01-02 10:00:00.${fraction}`;
    const rows = [
      // the current row first, as FOR SYSTEM_TIME ALL returns them
      hit(0, { id: '7', price: '3', ValidFrom: tick('0005000'), ValidTo: OPEN }, 2),
      hit(0, { id: '7', price: '1', ValidFrom: at(1), ValidTo: tick('0001000') }, 3),
      hit(0, { id: '7', price: '2', ValidFrom: tick('0001000'), ValidTo: tick('0005000') }, 4),
    ];
    expect(brief(buildHistory([file('t.csv')], rows, temporal()))).toEqual([
      'first[0-0]',
      'changed[1-1] price:1>2',
      'changed[2-2] price:2>3',
    ]);
    // two updates in one transaction: the same start, the history row's period empty
    const transaction = [
      hit(0, { id: '7', price: '3', ValidFrom: at(2), ValidTo: OPEN }, 2),
      hit(0, { id: '7', price: '1', ValidFrom: at(1), ValidTo: at(2) }, 3),
      hit(0, { id: '7', price: '2', ValidFrom: at(2), ValidTo: at(2) }, 4),
    ];
    expect(brief(buildHistory([file('t.csv')], transaction, temporal()))).toEqual([
      'first[0-0]',
      'changed[1-1] price:1>2',
      'changed[2-2] price:2>3',
    ]);
  });

  it('a column named like a period end is data in snapshots', () => {
    const offers = [
      hit(0, { sku: '1', price: '9', gueltig_bis: '2026-03-31', at: '2026-01-01' }),
      hit(1, { sku: '1', price: '9', gueltig_bis: '2026-06-30', at: '2026-01-02' }),
    ];
    const snapshots = options({ timestampField: 'at', periodEndField: 'gueltig_bis' });
    expect(brief(buildHistory([file('a.csv'), file('b.csv')], offers, snapshots))).toEqual([
      'first[0-0]',
      'changed[1-1] gueltig_bis:2026-03-31>2026-06-30',
    ]);
  });

  it('guesses the period end column', () => {
    expect(guessPeriodEnd(['id', 'ValidFrom', 'ValidTo'])).toBe('ValidTo');
    expect(guessPeriodEnd(['id', 'SysStartTime', 'SysEndTime'])).toBe('SysEndTime');
    expect(guessPeriodEnd(['id', 'gueltig_bis'])).toBe('gueltig_bis');
    expect(guessPeriodEnd(['id', 'updated_at'])).toBeNull();
  });
});

describe('buildHistory (JSON in columns)', () => {
  const files = ['d1', 'd2', 'd3'].map((name) => file(`${name}.csv`));
  const data = (price: string, lead: number, tags = '["herb"]') =>
    `{"price": ${price}, "tags": ${tags}, "suppliers": [{"id": "S-12", "lead_days": ${lead}}], "size": {"g": 50}}`;

  it('compares a JSON column field by field, numbers as written', () => {
    const hits = [
      hit(0, { id: '7', Data: data('2.50', 5) }),
      hit(1, { id: '7', Data: data('2.50', 7) }),
      hit(2, { id: '7', Data: data('2.79', 7, '["herb","organic"]') }),
    ];
    const history = buildHistory(files.slice(0, 3), hits, options());
    expect(history.fields).toEqual([
      'id',
      'Data.price',
      'Data.tags',
      'Data.suppliers[0].id',
      'Data.suppliers[0].lead_days',
      'Data.size.g',
    ]);
    expect(brief(history)).toEqual([
      'first[0-0]',
      'changed[1-1] Data.suppliers[0].lead_days:5>7',
      'changed[2-2] Data.price:2.50>2.79 Data.tags:["herb"]>["herb","organic"]',
    ]);
    // as one text, if asked
    expect(buildHistory(files.slice(0, 3), hits, options({ expandJson: false })).fields).toEqual(['id', 'Data']);
  });

  it('leaves text that only looks like JSON as it is', () => {
    const history = buildHistory(
      files.slice(0, 1),
      [hit(0, { id: '7', note: '{not json}', list: '[1, 2]' })],
      options(),
    );
    expect(history.fields).toEqual(['id', 'note', 'list']);
    expect(history.observations[0]?.fields).toEqual({ id: '7', note: '{not json}', list: '[1, 2]' });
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
    // PostgreSQL timestamptz: microseconds, and a zone of hours only when its minutes are 0
    expect(parseTimestamp('2026-03-14 09:30:00.123456+01', 'iso')).toBe(at + 123);
    expect(parseTimestamp('2026-03-14 05:30:00-03', 'iso')).toBe(at);
    expect(parseTimestamp('2026-03-14 14:00:00+05:30', 'iso')).toBe(at);
    expect(parseTimestamp('2026-03-14 08:30:00+1', 'iso')).toBeNull();
    // SQL Server datetime2(7): fractions truncated, so a period's open end stays in 9999
    expect(parseTimestamp('2026-03-14 08:30:00.1239999', 'iso')).toBe(at + 123);
    expect(parseTimestamp('9999-12-31 23:59:59.9999999', 'iso')).toBe(Date.UTC(9999, 11, 31, 23, 59, 59, 999));
    expect(parseTimestamp('soon', 'iso')).toBeNull();
  });

  it('detects the format the values are written in', () => {
    expect(detectTimestampFormat(['2026-01-02', '2026-01-03T10:00:00Z'])).toBe('iso');
    expect(detectTimestampFormat(['2026-01-05 08:00:00.123456+01', '2026-02-03 14:12:00+01'])).toBe('iso');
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
