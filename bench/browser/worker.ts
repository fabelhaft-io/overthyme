/** Benchmark worker: scans one file per message with the real core and reports the time. */
import { immediateContext } from '../../src/core/model/task.ts';
import { isGzipName, scanBlob, type ReadOptions } from '../../src/core/scan/read.ts';
import type { ScanSpec } from '../../src/core/scan/scanner.ts';

interface Job {
  file: File;
  spec: ScanSpec;
  options: ReadOptions;
  readOnly: boolean;
}

self.onmessage = async (event: MessageEvent<Job>) => {
  const { file, spec, options, readOnly } = event.data;
  const started = performance.now();
  let hits = 0;
  if (readOnly) {
    const size = options.readSize ?? 4 << 20;
    for (let at = 0; at < file.size; at += size) {
      await file.slice(at, at + size).arrayBuffer();
    }
  } else {
    await scanBlob(file, spec, immediateContext(), (found) => (hits += found.length), {
      ...options,
      gzip: isGzipName(file.name),
    });
  }
  postMessage({ name: file.name, bytes: file.size, hits, ms: performance.now() - started });
};
