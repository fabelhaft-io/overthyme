/**
 * The browser side of `bench/browser.ts`: scans the chosen files with a pool of workers (largest file first) and
 * returns the throughput. Not part of the app.
 */
import type { ReadOptions } from '../../src/core/scan/read.ts';
import type { ScanSpec } from '../../src/core/scan/scanner.ts';

interface Config {
  workers: number;
  spec: ScanSpec;
  options: ReadOptions;
  readOnly: boolean;
}

interface Done {
  name: string;
  bytes: number;
  hits: number;
  ms: number;
}

async function bench(config: Config): Promise<{ bytes: number; hits: number; ms: number; files: Done[] }> {
  const input = document.getElementById('files') as HTMLInputElement;
  const queue = [...(input.files ?? [])].sort((a, b) => b.size - a.size);
  const started = performance.now();
  const files: Done[] = [];
  const run = () =>
    new Promise<void>((resolve) => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      const next = () => {
        const file = queue.shift();
        if (!file) {
          worker.terminate();
          resolve();
          return;
        }
        worker.postMessage({ file, spec: config.spec, options: config.options, readOnly: config.readOnly });
      };
      worker.onmessage = (event: MessageEvent<Done>) => {
        files.push(event.data);
        next();
      };
      next();
    });
  await Promise.all(Array.from({ length: config.workers }, run));
  const ms = performance.now() - started;
  return {
    bytes: files.reduce((sum, file) => sum + file.bytes, 0),
    hits: files.reduce((sum, file) => sum + file.hits, 0),
    ms,
    files,
  };
}

(window as unknown as { bench: typeof bench }).bench = bench;
