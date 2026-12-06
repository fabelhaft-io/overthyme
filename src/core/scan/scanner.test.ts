import { describe, expect, it } from 'vitest';
import { immediateContext } from '../model/task.ts';
import { findAll, rarestByte, byteFrequencies } from './find.ts';
import { valueForms } from './patterns.ts';
import { scanBlob } from './read.ts';
import { countLines, QuotedFields } from './records.ts';
import { FileScanner, ScanError, type Hit, type ScanSpec } from './scanner.ts';

const encoder = new TextEncoder();

const csvSpec = (values: string[], extra: Partial<ScanSpec> = {}): ScanSpec => ({
  format: 'csv',
  delimiter: ',',
  keyField: 'sku',
  values,
  timestampField: null,
  ...extra,
});

/** Scans `bytes` pushed in pieces of `piece` bytes, with chunks of `chunkSize`. */
function scan(bytes: Uint8Array | string, spec: ScanSpec, chunkSize = 1 << 20, piece = 1 << 20) {
  const data = typeof bytes === 'string' ? encoder.encode(bytes) : bytes;
  const scanner = new FileScanner(spec, { chunkSize });
  const hits: Hit[] = [];
  for (let at = 0; at < data.length; at += piece) {
    hits.push(...scanner.push(data.subarray(at, at + piece)));
  }
  hits.push(...scanner.finish());
  return { hits, summary: scanner.summary() };
}

const brief = (hits: Hit[]) => hits.map((hit) => `${hit.value}@${hit.line}`);

describe('FileScanner (CSV)', () => {
  const csv = 'sku,name,price\n4711,Mug,12.50\n47,Cup,3\n9,"Plate 4711",4711\n4711,Mug,13.00\n';

  it('finds the records whose key column equals a value - not the value elsewhere, not a longer key', () => {
    const { hits, summary } = scan(csv, csvSpec(['4711']));
    expect(brief(hits)).toEqual(['0@2', '0@5']);
    expect(hits[0]?.fields).toEqual({ sku: '4711', name: 'Mug', price: '12.50' });
    expect(hits[1]?.offset).toBe(csv.indexOf('4711,Mug,13.00'));
    expect(summary).toMatchObject({ columns: ['sku', 'name', 'price'], encoding: 'utf-8', lines: 5 });
  });

  it('without a header: every row is data, the columns named by position', () => {
    const { hits, summary } = scan(
      '4711,Mug,12.50\n47,Cup,3\n4711,Mug,13.00\n',
      csvSpec(['4711'], { keyField: 'Column 1', header: false }),
    );
    expect(brief(hits)).toEqual(['0@1', '0@3']);
    expect(hits[0]?.fields).toEqual({ 'Column 1': '4711', 'Column 2': 'Mug', 'Column 3': '12.50' });
    expect(summary.columns).toEqual([]);
  });

  it('finds several values in one pass and compares trimmed keys', () => {
    const { hits } = scan('sku;x\n 47 ;a\n4711;b\n', csvSpec(['47', '4711'], { delimiter: ';' }));
    expect(brief(hits)).toEqual(['0@2', '1@3']);
  });

  it('reports the timestamp of the first data record', () => {
    const { summary } = scan('sku,at\n1,2026-01-02\n2,2026-01-03\n', csvSpec(['2'], { timestampField: 'at' }));
    expect(summary.firstTimestamp).toBe('2026-01-02');
  });

  it('skips line feeds inside quoted fields, and reads quotes inside unquoted fields as text', () => {
    const text = [
      'sku,note,code',
      '1,"two\nlines with 4711\nin them",x',
      '2,"a ""quoted"" word",y',
      '3,12" vinyl,z',
      '4711,"after',
      'a break",w',
      '5,"x\ny",4711',
      '',
    ].join('\n');
    const { hits } = scan(text, csvSpec(['4711']));
    expect(brief(hits)).toEqual(['0@7']);
    expect(hits[0]?.fields.note).toBe('after\na break');
    // the key column after a field with line breaks
    const late = scan('a,sku\n"x\ny",4711\n', csvSpec(['4711']));
    expect(brief(late.hits)).toEqual(['0@2']);
  });

  it('handles CRLF, a byte order mark and windows-1252', () => {
    const crlf = scan('﻿sku,name\r\nMüller,a\r\nx,b\r\n', csvSpec(['Müller']));
    expect(crlf.hits[0]?.fields).toEqual({ sku: 'Müller', name: 'a' });
    expect(crlf.hits[0]?.offset).toBe(3 + 'sku,name\r\n'.length);
    const latin = new Uint8Array([
      ...encoder.encode('sku,name\n'),
      0x4d,
      0xfc,
      0x6c,
      0x6c,
      0x65,
      0x72,
      0x2c,
      0x61,
      0x0a,
    ]);
    const result = scan(latin, csvSpec(['Müller']));
    expect(result.hits[0]?.fields.sku).toBe('Müller');
    expect(result.summary.encoding).toBe('windows-1252');
  });

  it('refuses files it cannot scan', () => {
    expect(() => scan('id,name\n1,a\n', csvSpec(['1']))).toThrow(ScanError);
    expect(() => scan(new Uint8Array([0xff, 0xfe, 0x73, 0, 0x6b, 0]), csvSpec(['1']))).toThrow(/UTF-16/);
    const long = `sku,x\n1,"${'y'.repeat(200)}`;
    expect(() =>
      new FileScanner(csvSpec(['1']), { chunkSize: 16, maxRecordBytes: 100 }).push(encoder.encode(long)),
    ).toThrow(/longer than/);
  });

  it('finds the same hits whatever the chunk boundaries (random files)', () => {
    let seed = 7;
    const random = (n: number) => {
      // in 32 bits (a product beyond 2^53 loses its low bits), and the high bits (the low ones repeat soon)
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >>> 16) % n;
    };
    const cells = ['4711', '47', 'x', '"4711"', '"a\n4711"', '"q""4711"', '12"', '', '"\r\n"'];
    for (let round = 0; round < 40; round++) {
      const rows = ['sku,a,b'];
      for (let r = 0; r < 30; r++) {
        rows.push([0, 1, 2].map(() => cells[random(cells.length)]).join(','));
      }
      const text = rows.join(random(2) ? '\n' : '\r\n') + '\n';
      const expected = scan(text, csvSpec(['4711', 'a\n4711'])).hits;
      for (const [chunkSize, piece] of [
        [1, 1],
        [5, 3],
        [17, 64],
        [64, 7],
      ] as const) {
        const { hits } = scan(text, csvSpec(['4711', 'a\n4711']), chunkSize, piece);
        expect(hits).toEqual(expected);
      }
    }
  });
});

describe('FileScanner (JSON Lines)', () => {
  const spec = (values: string[]): ScanSpec => ({
    format: 'jsonl',
    delimiter: ',',
    keyField: 'item.sku',
    values,
    timestampField: 'at',
  });

  it('finds records by a path, with escaped values, and counts lines it cannot parse', () => {
    const lines = [
      '{"at":"2026-01-01","item":{"sku":"4711","price":12.5}}',
      '{"at":"2026-01-02","item":{"sku":"M\\u00fcller"}}',
      '{"at":"2026-01-03","item":{"sku":"4711"',
      '{"at":"2026-01-04","note":"4711","item":{"sku":"1"}}',
      '{"at":"2026-01-05","item":{"sku":"4711","price":13}}',
    ];
    const { hits, summary } = scan(lines.join('\n'), spec(['4711', 'Müller']));
    expect(brief(hits)).toEqual(['0@1', '1@2', '0@5']);
    expect(hits[0]?.fields).toEqual({ at: '2026-01-01', 'item.sku': '4711', 'item.price': '12.5' });
    expect(summary).toMatchObject({ unparsable: 1, firstTimestamp: '2026-01-01', lines: 5 });
    expect(summary.columns).toEqual(['at', 'item.sku', 'item.price']);
  });
});

describe('prefilter', () => {
  it('anchors on the rarest byte and finds every occurrence', () => {
    const haystack = encoder.encode('4444 4711 47114711');
    const bytes = encoder.encode('4711');
    const anchor = rarestByte(bytes, byteFrequencies(haystack));
    expect(anchor).toBe(1);
    const found: number[] = [];
    findAll(haystack, { bytes, anchor, value: 0 }, found);
    expect(found).toEqual([5, 10, 14]);
  });

  it('knows the forms a value takes in CSV and JSON', () => {
    expect(valueForms('a"b', 'csv')).toEqual(['a"b', 'a""b']);
    expect(valueForms('Müller', 'jsonl')).toEqual(['Müller', 'M\\u00fcller', 'M\\u00FCller']);
  });

  it('counts line feeds in any range, aligned or not', () => {
    const bytes = encoder.encode('a\nbb\n\n\nccc\nd\n\n'.repeat(5));
    const naive = (data: Uint8Array, from: number, to: number) =>
      data.subarray(from, to).filter((byte) => byte === 10).length;
    for (const data of [bytes, bytes.subarray(1), bytes.subarray(3)]) {
      for (let from = 0; from < 9; from++) {
        for (let to = from; to <= data.length; to++) {
          expect(countLines(data, from, to)).toBe(naive(data, from, to));
        }
      }
    }
  });

  it('marks quoted fields only where a quote opens a field', () => {
    const text = encoder.encode('a,"b\nc",d"e,"f""g"\n"open');
    const quoted = new QuotedFields(text, 0x2c, false);
    expect(quoted.count).toBe(3);
    expect(quoted.contains(4)).toBe(true);
    expect(quoted.contains(9)).toBe(false);
    expect(quoted.contains(text.length - 1)).toBe(true);
  });
});

describe('scanBlob', () => {
  it('reads a blob by slices and as a (gzip) stream, with the same hits', async () => {
    const text = 'sku,x\n' + Array.from({ length: 5000 }, (_, i) => `${i % 97 === 0 ? 4711 : i},${i}`).join('\n');
    const results: string[][] = [];
    for (const options of [
      { mode: 'slice' as const, readSize: 1000 },
      // smaller than a record: the read size grows until a record fits
      { mode: 'slice' as const, readSize: 3 },
      { mode: 'stream' as const },
    ]) {
      const hits: Hit[] = [];
      await scanBlob(new Blob([text]), csvSpec(['4711']), immediateContext(), (found) => hits.push(...found), {
        ...options,
        chunkSize: 4096,
      });
      results.push(brief(hits));
    }
    const gzipped = await new Response(
      new Blob([text])
        .stream()
        .pipeThrough(new CompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>),
    ).blob();
    const hits: Hit[] = [];
    const progress: number[] = [];
    await scanBlob(
      gzipped,
      csvSpec(['4711']),
      { ...immediateContext(), progress: (_, done) => progress.push(done) },
      (found) => hits.push(...found),
      { gzip: true, chunkSize: 4096 },
    );
    results.push(brief(hits));
    expect(results[0]).toHaveLength(53); // every 97th row, and the row of i = 4711
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
    expect(results[3]).toEqual(results[0]);
    expect(progress.at(-1)).toBe(gzipped.size);
  });
});
