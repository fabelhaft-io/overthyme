import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseRecord } from './csv.ts';
import { encodeWindows1252 } from './encoding.ts';
import { csvLayout, inspectHead, looksLikeHeader } from './inspect.ts';
import { flattenJson } from './jsonl.ts';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('CSV records', () => {
  it('splits fields like spreadsheet programs', () => {
    expect(parseRecord('a,"b,c","d ""e""",f\r', ',')).toEqual(['a', 'b,c', 'd "e"', 'f']);
    expect(parseRecord('12" vinyl,"x"y,', ',')).toEqual(['12" vinyl', 'xy', '']);
    expect(parseRecord('"two\nlines";z', ';')).toEqual(['two\nlines', 'z']);
  });

  it('detects the delimiter from the first lines', () => {
    expect(detectDelimiter('a;b;c\n1;2;3\n4;5;6\n')).toBe(';');
    expect(detectDelimiter('a\tb\n1\t2\n')).toBe('\t');
    expect(detectDelimiter('a,b;c\n1,2;3\n')).toBe(',');
    expect(detectDelimiter('just text\nmore text\n')).toBeNull();
  });
});

describe('CSV without a header', () => {
  it('tells a header from a row of data by numbers and dates in it', () => {
    expect(looksLikeHeader(['sku', 'name', 'price'])).toBe(true);
    expect(looksLikeHeader(['', 'name'])).toBe(true);
    expect(looksLikeHeader(['4711', 'Mug', '12.50'])).toBe(false);
    expect(looksLikeHeader(['A-12', 'Mug', '2,49'])).toBe(false);
    expect(looksLikeHeader(['x', '2026-03-14 08:30'])).toBe(false);
    expect(looksLikeHeader(['x', '14.03.2026'])).toBe(false);
    expect(looksLikeHeader(['Garden thyme', 'active'])).toBe(true);
  });

  it('names the columns by position and keeps the first row as data', () => {
    expect(inspectHead(bytes('4711;Mug;12,50\n4712;Cup;3,00\n'), true)).toMatchObject({
      format: 'csv',
      delimiter: ';',
      header: false,
      columns: ['Column 1', 'Column 2', 'Column 3'],
      sample: [
        ['4711', 'Mug', '12,50'],
        ['4712', 'Cup', '3,00'],
      ],
    });
    // as many columns as the widest row
    expect(csvLayout([['1'], ['2', 'x', 'y']], false).columns).toEqual(['Column 1', 'Column 2', 'Column 3']);
    expect(
      csvLayout(
        [
          ['a', 'b'],
          ['1', '2'],
        ],
        true,
      ),
    ).toEqual({ columns: ['a', 'b'], sample: [['1', '2']] });
  });
});

describe('inspectHead', () => {
  it('finds CSV with its header and JSON Lines with their paths', () => {
    expect(inspectHead(bytes('﻿sku;name\n1;a\n2;b\n'), true)).toMatchObject({
      format: 'csv',
      delimiter: ';',
      header: true,
      columns: ['sku', 'name'],
      sample: [
        ['1', 'a'],
        ['2', 'b'],
      ],
    });
    expect(inspectHead(bytes('{"a":1,"b":{"c":2}}\n{"a":2,"d":3}\n{"cut'), false)).toMatchObject({
      format: 'jsonl',
      columns: ['a', 'b.c', 'd'],
    });
  });

  it('explains what it cannot search', () => {
    expect(inspectHead(bytes('["a", 1]'), true)).toMatchObject({
      format: null,
      reason: expect.stringContaining('no array of objects'),
    });
    expect(inspectHead(new Uint8Array([0xff, 0xfe, 0x61, 0]), true)).toMatchObject({
      reason: expect.stringContaining('UTF-16'),
    });
    expect(inspectHead(new Uint8Array([1, 2, 0, 3]), true)).toMatchObject({ reason: 'a binary file' });
    expect(inspectHead(bytes('  \n'), true)).toMatchObject({ reason: 'an empty file' });
  });
});

describe('JSON and encodings', () => {
  it('flattens objects to paths', () => {
    expect(flattenJson({ a: { b: 1, c: [1, 2], d: {} }, e: null, f: 'x' })).toEqual({
      'a.b': '1',
      'a.c': '[1,2]',
      'a.d': '{}',
      e: 'null',
      f: 'x',
    });
    expect(flattenJson(5)).toEqual({ $: '5' });
  });

  it('encodes windows-1252, or says it cannot', () => {
    expect([...(encodeWindows1252('Müller €') ?? [])]).toEqual([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x20, 0x80]);
    expect(encodeWindows1252('中')).toBeNull();
  });
});
