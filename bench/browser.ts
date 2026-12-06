/**
 * Scan throughput in Chromium (CLAUDE.md, "Limits & performance"): the real core in a pool of workers, on files
 * chosen through a file input - as the app reads them.
 *
 *   node bench/browser.ts <dir> [--format csv|jsonl|json|xml] [--workers 1,2,4,8] [--mode slice|stream] [--chunk 4]
 *                         [--read-only]
 *
 * Files just written are in the OS cache: this measures what the scan can do, not the disk.
 */
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
}

const dir = process.argv[2] ?? 'bench/out/csv';
const format = (['jsonl', 'json', 'xml'] as const).find((name) => name === argument('format', 'csv')) ?? 'csv';
const mode = argument('mode', 'slice');
const chunk = Number(argument('chunk', '4')) * (1 << 20);
const readOnly = process.argv.includes('--read-only');
const pools = argument('workers', '1,2,4,8').split(',').map(Number);
const paths = readdirSync(dir)
  .sort()
  .map((name) => resolve(join(dir, name)));

const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5199/bench/browser/index.html');
  await page.locator('#files').setInputFiles(paths);
  for (const workers of pools) {
    const result = await page.evaluate(
      (config) =>
        (window as unknown as { bench: (c: unknown) => Promise<{ bytes: number; hits: number; ms: number }> }).bench(
          config,
        ),
      {
        workers,
        readOnly,
        spec: {
          format,
          delimiter: ',',
          keyField: 'sku',
          values: ['4711'],
          timestampField: 'updated_at',
          // the generator's records (the app finds them by inspecting each file)
          xmlRecord: { name: 'article', depth: 1 },
        },
        options: { mode, chunkSize: chunk, readSize: chunk },
      },
    );
    console.log(
      `${workers} worker(s): ${(result.bytes / 1e9).toFixed(2)} GB, ${result.hits} hits, ${(result.ms / 1000).toFixed(1)} s, ` +
        `${(result.bytes / 1e6 / (result.ms / 1000)).toFixed(0)} MB/s (${readOnly ? 'read only' : `${format}, ${mode}, ${chunk >> 20} MiB`})`,
    );
  }
} finally {
  await browser.close();
  await server.close();
}
