import { describe, expect, it } from 'vitest';
import { immediateContext } from '../model/task.ts';
import { scanBlob } from '../scan/read.ts';
import { buildHistory, DEFAULT_HISTORY_OPTIONS, guessMode, type HistoryFile, type HistoryHit } from './history.ts';

/**
 * The example at the top of the README, end to end: a year of generated daily snapshots, scanned for 4711 and turned
 * into its history.
 */

/** Day `index` of 2026 as ISO date text. */
const day = (index: number) => new Date(Date.UTC(2026, 0, 2 + index)).toISOString().slice(0, 10);

function snapshot(index: number): string {
  const date = day(index);
  const rows = ['sku,name,price,stock,status,exported_at'];
  for (let sku = 4700; sku < 4730; sku++) {
    if (sku === 4711) {
      const price = date < '2026-03-14' ? '12.50' : '13.00';
      const stock = date < '2026-03-14' ? '40' : date === '2026-03-14' ? '0' : '25';
      const status = date < '2026-09-30' ? 'active' : 'archived';
      rows.push(`4711,Garden thyme,${price},${stock},${status},${date}T05:00:00Z`);
    } else {
      rows.push(`${sku},Article ${sku},5.00,10,active,${date}T05:00:00Z`);
    }
  }
  return rows.join('\n') + '\n';
}

describe('the README example', () => {
  it('365 daily snapshots of sku 4711 make 4 versions', async () => {
    const files: HistoryFile[] = [];
    const hits: HistoryHit[] = [];
    for (let index = 0; index < 365; index++) {
      const summary = await scanBlob(
        new Blob([snapshot(index)]),
        { format: 'csv', delimiter: ',', keyField: 'sku', values: ['4711'], timestampField: 'exported_at' },
        immediateContext(),
        (found) => {
          for (const hit of found) {
            hits.push({ file: index, line: hit.line, fields: hit.fields });
          }
        },
      );
      files.push({ path: `${day(index)}.csv`, modified: 0, firstTimestamp: summary.firstTimestamp, scanned: true });
    }
    expect(hits).toHaveLength(365);
    expect(guessMode(hits)).toBe('snapshots');

    const history = buildHistory(files, hits, { ...DEFAULT_HISTORY_OPTIONS, timestampField: 'exported_at' });
    const brief = history.versions.map(
      (version) =>
        `${history.observations[version.from]?.timestamp?.slice(0, 10)} ${version.kind}` +
        version.changes.map((change) => `, ${change.field} ${change.old} -> ${change.new}`).join(''),
    );
    expect(brief).toEqual([
      '2026-01-02 first',
      '2026-03-14 changed, price 12.50 -> 13.00, stock 40 -> 0',
      '2026-03-15 changed, stock 0 -> 25',
      '2026-09-30 changed, status active -> archived',
    ]);
    expect(history.versions[0]?.fields).toMatchObject({ price: '12.50', stock: '40', status: 'active' });
  });
});
