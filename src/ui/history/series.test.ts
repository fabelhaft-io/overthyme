import { describe, expect, it } from 'vitest';
import { buildHistory, DEFAULT_HISTORY_OPTIONS, type HistoryFile } from '../../core/history/history.ts';
import { defaultField, fieldSeries, niceTicks, parseNumber } from './series.ts';

const files: HistoryFile[] = Array.from({ length: 5 }, (_, index) => ({
  path: `d${index}.csv`,
  modified: 0,
  firstTimestamp: null,
  scanned: true,
}));

const history = buildHistory(
  files,
  [
    { file: 0, line: 2, fields: { sku: '1', name: 'Mug', price: '12.50', stock: '4' } },
    { file: 1, line: 2, fields: { sku: '1', name: 'Mug', price: '12,50 ', stock: '3' } },
    { file: 3, line: 2, fields: { sku: '1', name: 'Cup', price: '13', stock: '2' } },
    { file: 4, line: 2, fields: { sku: '1', name: 'Cup', price: '13', stock: '1' } },
  ],
  { ...DEFAULT_HISTORY_OPTIONS, trim: true },
);

describe('field series', () => {
  it('parses numbers as exports write them', () => {
    expect(parseNumber('12.50')).toBe(12.5);
    expect(parseNumber(' -3 ')).toBe(-3);
    expect(parseNumber('1,5')).toBe(1.5);
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('.5')).toBe(0.5);
    for (const text of ['', '12 €', '1.234,50', 'abc', '1,2,3']) {
      expect(parseNumber(text)).toBeNull();
    }
  });

  it('makes runs of equal values, with gaps where the record is absent', () => {
    const series = fieldSeries(history, 'price', true);
    expect(series.runs.map((run) => [run.from, run.to, run.value])).toEqual([
      [0, 0, '12.50'],
      [1, 1, '12,50'],
      [2, 2, null],
      [3, 4, '13'],
    ]);
    expect(series.numeric).toBe(true);
    expect([series.min, series.max]).toEqual([12.5, 13]);
    expect(fieldSeries(history, 'name', true).numeric).toBe(false);
  });

  it('starts with the field that changes most', () => {
    expect(defaultField(history, ['sku'])).toBe('stock');
    expect(defaultField(history, ['sku', 'stock', 'name', 'price'])).toBeNull();
  });

  it('puts axis ticks on round numbers', () => {
    expect(niceTicks(0, 60)).toEqual([0, 20, 40, 60]);
    expect(niceTicks(12.5, 13)).toEqual([12.4, 12.6, 12.8, 13]);
    expect(niceTicks(2.49, 2.99)).toEqual([2.4, 2.6, 2.8, 3]);
    expect(niceTicks(5, 5)).toEqual([4.5, 5, 5.5]);
    expect(niceTicks(-3, 7)).toEqual([-5, 0, 5, 10]);
  });
});
