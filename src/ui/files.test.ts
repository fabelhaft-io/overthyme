import { describe, expect, it } from 'vitest';
import { guessKeyColumn, guessTimestampColumn, moveItem, sortEntries, toEntries, type FileEntry } from './files.ts';

describe('files', () => {
  it('sorts by path in natural order and drops hidden and system files', () => {
    const file = (name: string) => ({ file: new File([''], name.split('/').pop() ?? name), path: name });
    const entries = toEntries([
      file('x/export_10.csv'),
      file('x/export_9.csv'),
      file('x/.DS_Store'),
      file('Thumbs.db'),
    ]);
    expect(entries.map((entry) => entry.path)).toEqual(['x/export_9.csv', 'x/export_10.csv']);
    expect(entries.every((entry) => entry.included)).toBe(true);
  });

  it('guesses the key and timestamp columns from their names', () => {
    expect(guessKeyColumn(['name', 'Artikelnummer', 'price'])).toBe('Artikelnummer');
    expect(guessKeyColumn(['name', 'SKU'])).toBe('SKU');
    expect(guessKeyColumn(['a', 'b'])).toBe('a');
    // XML attributes
    expect(guessKeyColumn(['name', '@id'])).toBe('@id');
    expect(guessKeyColumn(['name', 'supplier.@id'])).toBe('supplier.@id');
    expect(guessTimestampColumn(['sku', 'updated_at'])).toBe('updated_at');
    expect(guessTimestampColumn(['sku', 'Datum'])).toBe('Datum');
    expect(guessTimestampColumn(['sku', 'at'])).toBe('at');
    expect(guessTimestampColumn(['sku', 'price'])).toBeNull();
    expect(guessTimestampColumn(['id', 'meta.createdAt'])).toBe('meta.createdAt');
    expect(guessTimestampColumn(['id', 'item.@at'])).toBe('item.@at');
    expect(guessTimestampColumn(['nr', 'Lieferdatum'])).toBe('Lieferdatum');
    // whole words only: stock (Bestand) and condition (Zustand) are no "Stand", a candidate is no date
    expect(guessTimestampColumn(['artikelnr', 'bezeichnung', 'bestand', 'Zustand', 'candidate'])).toBeNull();
    expect(guessTimestampColumn(['artikelnr', 'bestand', 'Stand'])).toBe('Stand');
    // a name ending in a word that says otherwise
    expect(guessTimestampColumn(['sku', 'created_by', 'update_count', 'time_zone', 'updated_at'])).toBe('updated_at');
    // a name that sounds right, but values that aren't timestamps
    expect(guessTimestampColumn(['sku', 'changed', 'at'], { changed: ['true', 'false'], at: ['2026-01-01'] })).toBe(
      'at',
    );
    // temporal tables: the start of the period, though its end matches too
    expect(guessTimestampColumn(['id', 'SysEndTime', 'SysStartTime'])).toBe('SysStartTime');
    expect(guessTimestampColumn(['id', 'Data', 'ValidFrom', 'ValidTo'])).toBe('ValidFrom');
    // no name says it (no header): the first column whose values are dates - not Unix times, ids look like them
    const samples = { 'Column 1': ['1767225600', '1767312000'], 'Column 2': ['Mug'], 'Column 3': ['14.03.2026'] };
    expect(guessTimestampColumn(['Column 1', 'Column 2', 'Column 3'], samples)).toBe('Column 3');
  });

  it('sorts by the date in the name, modification date or first record, files it cannot place last', () => {
    const entry = (path: string, lastModified = 0): FileEntry => ({
      file: new File([''], path.split('/').pop() ?? path, { lastModified }),
      path,
      included: true,
    });
    const entries = [
      entry('in/b.csv', 30),
      entry('in/export 14.03.2026.csv', 10),
      entry('in/export_2026-02-01.csv', 20),
      entry('in/a.csv', 40),
    ];
    const paths = (sorted: FileEntry[]) => sorted.map((sortedEntry) => sortedEntry.path);
    expect(paths(sortEntries(entries, 'name'))).toEqual([
      'in/a.csv',
      'in/b.csv',
      'in/export 14.03.2026.csv',
      'in/export_2026-02-01.csv',
    ]);
    expect(paths(sortEntries(entries, 'date-in-name'))).toEqual([
      'in/export_2026-02-01.csv',
      'in/export 14.03.2026.csv',
      'in/a.csv',
      'in/b.csv',
    ]);
    expect(paths(sortEntries(entries, 'modified'))).toEqual([
      'in/export 14.03.2026.csv',
      'in/export_2026-02-01.csv',
      'in/b.csv',
      'in/a.csv',
    ]);
    const first = new Map([
      ['in/a.csv', '03.01.2026'],
      ['in/b.csv', '01.01.2026'],
      ['in/export_2026-02-01.csv', '02.01.2026'],
    ]);
    expect(paths(sortEntries(entries, 'first-record', first))).toEqual([
      'in/b.csv',
      'in/export_2026-02-01.csv',
      'in/a.csv',
      'in/export 14.03.2026.csv',
    ]);
  });

  it('moves an item to another position', () => {
    expect(moveItem([10, 11, 12, 13], 0, 2)).toEqual([11, 12, 10, 13]);
    expect(moveItem([10, 11, 12, 13], 3, 0)).toEqual([13, 10, 11, 12]);
    expect(moveItem([10, 11, 12], 0, 9)).toEqual([11, 12, 10]);
    expect(moveItem([10, 11, 12], 5, 0)).toEqual([10, 11, 12]);
  });
});
