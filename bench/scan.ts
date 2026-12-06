/**
 * Scan throughput in Node, one thread (CLAUDE.md, "Limits & performance"): how fast the core scans files that are
 * in the OS cache - an upper limit of what one worker can do, independent of the disk.
 *
 *   node bench/scan.ts <dir> [--format csv|jsonl|json|xml] [--mode slice|stream] [--chunk 4] [--read-only]
 *
 * `--read-only` only reads the bytes (no scan): the cost of reading alone.
 */
import { openAsBlob, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { immediateContext } from '../src/core/model/task.ts';
import { isGzipName, scanBlob, type ReadMode } from '../src/core/scan/read.ts';
import type { Hit } from '../src/core/scan/scanner.ts';

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
}

const dir = process.argv[2] ?? 'bench/out/data';
const format = (['jsonl', 'json', 'xml'] as const).find((name) => name === argument('format', 'csv')) ?? 'csv';
const mode = argument('mode', 'slice') as ReadMode;
const chunk = Number(argument('chunk', '4')) * (1 << 20);
const readOnly = process.argv.includes('--read-only');

const names = readdirSync(dir).sort();
let bytes = 0;
let hits = 0;
const started = performance.now();
for (const name of names) {
  const blob = await openAsBlob(join(dir, name));
  bytes += blob.size;
  if (readOnly) {
    for (let at = 0; at < blob.size; at += chunk) {
      await blob.slice(at, at + chunk).arrayBuffer();
    }
    continue;
  }
  const found: Hit[] = [];
  const summary = await scanBlob(
    blob,
    {
      format,
      delimiter: ',',
      keyField: 'sku',
      values: ['4711'],
      timestampField: 'updated_at',
      // the generator's records (the app finds them by inspecting each file)
      xmlRecord: { name: 'article', depth: 1 },
    },
    immediateContext(),
    (batch) => found.push(...batch),
    { mode, chunkSize: chunk, readSize: chunk, gzip: isGzipName(name) },
  );
  hits += found.length;
  if (found.length !== 1) {
    console.warn(`${name}: ${found.length} hits (expected 1), ${summary.lines} lines`);
  }
}
const seconds = (performance.now() - started) / 1000;
console.log(
  `${names.length} files, ${(bytes / 1e9).toFixed(2)} GB, ${hits} hits: ${seconds.toFixed(1)} s, ` +
    `${(bytes / 1e6 / seconds).toFixed(0)} MB/s (${readOnly ? 'read only' : `${format}, ${mode}, ${chunk >> 20} MiB`})`,
);
