import { describe, expect, it } from 'vitest';
import { inspectHead } from '../formats/inspect.ts';
import { flattenJson, parseJson } from '../formats/jsonl.ts';
import { immediateContext } from '../model/task.ts';
import { inspectFile, scanBlob } from './read.ts';
import { FileScanner, ScanError, type Hit, type ScanSpec } from './scanner.ts';

const encoder = new TextEncoder();

const spec = (values: string[], extra: Partial<ScanSpec> = {}): ScanSpec => ({
  format: 'json',
  delimiter: ',',
  keyField: 'sku',
  values,
  timestampField: null,
  ...extra,
});

/** Scans `text` pushed in pieces of `piece` bytes, with chunks of `chunkSize`. */
function scan(text: string, scanSpec: ScanSpec, chunkSize = 1 << 20, piece = 1 << 20) {
  const data = encoder.encode(text);
  const scanner = new FileScanner(scanSpec, { chunkSize });
  const hits: Hit[] = [];
  for (let at = 0; at < data.length; at += piece) {
    for (const hit of scanner.push(data.subarray(at, at + piece))) {
      hits.push(hit);
    }
  }
  for (const hit of scanner.finish()) {
    hits.push(hit);
  }
  return { hits, summary: scanner.summary() };
}

const brief = (hits: Hit[]) => hits.map((hit) => `${hit.value}@${hit.line}:${hit.fields['name'] ?? ''}`);

describe('FileScanner (JSON arrays)', () => {
  it('finds records of a pretty-printed array, across lines', () => {
    const records = [
      { sku: '1', name: 'a' },
      { sku: '4711', name: 'b', meta: { at: '2026-01-02' } },
      { sku: '2', name: 'c', note: '4711' },
      { sku: 4711, name: 'd' },
    ];
    const { hits, summary } = scan(JSON.stringify(records, null, 2), spec(['4711'], { timestampField: 'meta.at' }));
    expect(brief(hits)).toEqual(['0@6:b', '0@18:d']);
    expect(hits[0]?.fields).toEqual({ sku: '4711', name: 'b', 'meta.at': '2026-01-02' });
    expect(summary).toMatchObject({ firstTimestamp: null, unparsable: 0 });
  });

  it('finds records of a compact array and of an array inside a wrapper object', () => {
    const compact = JSON.stringify([{ sku: '4711', name: 'a' }, { sku: '1' }, { sku: '4711', name: 'b' }]);
    expect(brief(scan(compact, spec(['4711'])).hits)).toEqual(['0@1:a', '0@1:b']);
    const wrapped = JSON.stringify({
      meta: { count: 2, sku: '4711' },
      items: [{ sku: '4711', name: 'a', at: 'x' }, { sku: '9' }],
    });
    const { hits, summary } = scan(wrapped, spec(['4711'], { timestampField: 'at' }));
    expect(brief(hits)).toEqual(['0@1:a']);
    expect(summary.firstTimestamp).toBe('x');
  });

  it('ignores braces and quotes inside strings, and nested records with the same key', () => {
    const text = [
      '[',
      '  {"sku": "1", "name": "has } and ] and \\" and {", "variants": [{"sku": "4711"}]},',
      '  {"sku": "4711", "name": "real \\\\", "tags": ["{", "["]},',
      '  {"sku": "M\\u00fcller", "name": "escaped"}',
      ']',
    ].join('\n');
    const { hits } = scan(text, spec(['4711', 'Müller']));
    expect(brief(hits)).toEqual(['0@3:real \\', '1@4:escaped']);
  });

  it('keeps numbers as written', () => {
    const { hits } = scan('[{"sku": 12345678901234567890, "price": 12.50, "n": 1e3}]', spec(['12345678901234567890']));
    expect(hits[0]?.fields).toEqual({ sku: '12345678901234567890', price: '12.50', n: '1e3' });
    expect(flattenJson(parseJson('{"a":[1.50,{"b":2}],"c":{}}'))).toEqual({ a: '[1.50,{"b":2}]', c: '{}' });
  });

  it('finds the same hits whatever the chunk boundaries (random files)', () => {
    let seed = 11;
    const random = (n: number) => {
      // in 32 bits (a product beyond 2^53 loses its low bits), and the high bits (the low ones repeat soon)
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >>> 16) % n;
    };
    const strings = ['4711', 'x', '{', '}', '[', ']', '"', '\\', '\\"', 'a\nb', '47114711'];
    for (let round = 0; round < 40; round++) {
      const records = Array.from({ length: 25 }, () => ({
        sku: random(3) === 0 ? '4711' : strings[random(strings.length)],
        name: strings[random(strings.length)],
        nested: random(2) ? { sku: '4711', list: [{ sku: '4711' }] } : [],
      }));
      const text = random(2) ? JSON.stringify(records, null, random(2) ? 2 : '\t') : JSON.stringify({ data: records });
      const expected = scan(text, spec(['4711'])).hits;
      expect(expected).toHaveLength(records.filter((record) => record.sku === '4711').length);
      for (const [chunkSize, piece] of [
        [1, 1],
        [5, 3],
        [17, 64],
        [64, 7],
      ] as const) {
        expect(scan(text, spec(['4711']), chunkSize, piece).hits).toEqual(expected);
      }
    }
  });

  it('counts a record cut off at the end, and refuses files without an array of objects', () => {
    const { hits, summary } = scan('[{"sku":"4711","name":"a"},{"sku":"4711","na', spec(['4711']));
    expect(brief(hits)).toEqual(['0@1:a']);
    expect(summary.unparsable).toBe(1);
    expect(() => scan('{"sku":"4711"}', spec(['4711']))).toThrow(ScanError);
    expect(() => scan('[1, 2, 4711]', spec(['4711']))).toThrow('no array of objects');
    expect(() => scan('['.repeat(2000), spec(['4711']))).toThrow('nested deeper');
  });

  it('reads by slices with the same hits, growing the read size for a long record', async () => {
    const records = Array.from({ length: 300 }, (_, index) => ({
      sku: index % 30 === 0 ? '4711' : String(index),
      name: `n${index}`,
      text: 'x'.repeat(index % 7 === 0 ? 3000 : 10),
    }));
    const text = JSON.stringify({ items: records }, null, 2);
    const expected = brief(scan(text, spec(['4711'])).hits);
    for (const readSize of [1000, 3]) {
      const hits: Hit[] = [];
      await scanBlob(new Blob([text]), spec(['4711']), immediateContext(), (found) => hits.push(...found), {
        mode: 'slice',
        readSize,
      });
      expect(brief(hits)).toEqual(expected);
    }
    expect(expected).toHaveLength(10);
  });
});

describe('inspecting JSON files', () => {
  const head = (text: string, whole = true) => inspectHead(encoder.encode(text), whole);

  it('tells JSON arrays (also in a wrapper) from JSON Lines', () => {
    expect(head('[\n  {"sku": "1", "item": {"price": 2}},\n  {"sku": "2", "at": "x"}\n]')).toMatchObject({
      format: 'json',
      columns: ['sku', 'item.price', 'at'],
    });
    expect(head('{"items": [{"sku": "1"}]}')).toMatchObject({ format: 'json', columns: ['sku'] });
    expect(head('{\n  "items": [\n    {"sku": "1"}\n  ]\n}')).toMatchObject({ format: 'json', columns: ['sku'] });
    expect(head('{"sku": "1"}\n{"sku": "2"}\n')).toMatchObject({ format: 'jsonl', columns: ['sku'] });
    // one object, no array of records in it: one line of JSON Lines
    expect(head('{"sku": "1"}')).toMatchObject({ format: 'jsonl' });
    expect(head('[1, 2, 3]')).toMatchObject({ format: null, reason: 'JSON, but no array of objects (records) in it' });
    expect(head('[{"sku": "1", "x": "' + 'y'.repeat(100), false)).toMatchObject({ format: null, incomplete: true });
  });

  it('reads a longer head when the first record is larger than the usual one', async () => {
    const big = JSON.stringify([{ sku: '1', text: 'x'.repeat(200_000) }, { sku: '2' }]);
    expect(await inspectFile(new Blob([big]), 'big.json')).toMatchObject({ format: 'json', columns: ['sku', 'text'] });
    const huge = '[{"sku": "1", "text": "' + 'x'.repeat(17 << 20);
    expect(await inspectFile(new Blob([huge]), 'huge.json')).toMatchObject({
      format: null,
      reason: 'no complete JSON record in the first 16 MB',
    });
  });
});
