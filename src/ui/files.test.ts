import { describe, expect, it } from 'vitest';
import { guessKeyColumn, guessTimestampColumn, toEntries } from './files.ts';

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
    expect(guessTimestampColumn(['sku', 'updated_at'])).toBe('updated_at');
    expect(guessTimestampColumn(['sku', 'Datum'])).toBe('Datum');
    expect(guessTimestampColumn(['sku', 'at'])).toBe('at');
    expect(guessTimestampColumn(['sku', 'price'])).toBeNull();
  });
});
