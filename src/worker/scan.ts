/**
 * The scan worker. Started by the page as an inline (blob:) worker, so it inherits the page's Content Security
 * Policy (vite.config.ts); the pool runs several of them, one file each at a time.
 */
import { CancelledError, type TaskContext } from '../core/model/task.ts';
import { inspectFile, isGzipName, scanBlob } from '../core/scan/read.ts';
import { ScanError, type Hit } from '../core/scan/scanner.ts';
import { POST_INTERVAL_MS, type ScanEvent, type ScanRequest } from './protocol.ts';

/** The parts of the worker scope used here (the project compiles against the DOM lib, not the WebWorker lib). */
interface WorkerScope {
  postMessage(message: ScanEvent): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ScanRequest>) => void): void;
}

const scope = self as unknown as WorkerScope;

async function scan(request: ScanRequest): Promise<void> {
  const { file, blob, name, spec, options } = request;
  const started = performance.now();
  let batch: Hit[] = [];
  let lastPost = 0;
  let done = 0;
  const flush = () => {
    if (batch.length > 0) {
      scope.postMessage({ kind: 'hits', file, hits: batch });
      batch = [];
    }
    scope.postMessage({ kind: 'progress', file, done });
    lastPost = performance.now();
  };
  const ctx: TaskContext = {
    signal: new AbortController().signal,
    // nothing else to serve: the worker only scans, and cancelling terminates it
    checkpoint: () => Promise.resolve(),
    progress: (_phase, bytes) => {
      done = bytes;
      if (performance.now() - lastPost >= POST_INTERVAL_MS) {
        flush();
      }
    },
  };
  try {
    let delimiter = spec.delimiter;
    let format = spec.format;
    let xmlRecord = spec.xmlRecord;
    if (spec.format === 'csv' && delimiter === null) {
      const inspection = await inspectFile(blob, name);
      if (inspection.format !== 'csv') {
        throw new ScanError(inspection.format === null ? inspection.reason : 'not a CSV file');
      }
      delimiter = inspection.delimiter;
    } else if (spec.format === 'xml') {
      // each file's own record element (the same name, usually)
      const inspection = await inspectFile(blob, name);
      if (inspection.format !== 'xml') {
        throw new ScanError(inspection.format === null ? inspection.reason : 'not an XML file');
      }
      xmlRecord = inspection.record;
    } else if (spec.format !== 'csv') {
      // JSON Lines and JSON arrays can be mixed: each file is read as what it is
      const inspection = await inspectFile(blob, name);
      if (inspection.format !== 'json' && inspection.format !== 'jsonl') {
        throw new ScanError(inspection.format === null ? inspection.reason : 'not a JSON file');
      }
      format = inspection.format;
    }
    const summary = await scanBlob(
      blob,
      { ...spec, format, delimiter: delimiter ?? ',', ...(xmlRecord ? { xmlRecord } : {}) },
      ctx,
      (hits) => {
        // not push(...hits): a batch can hold more hits than a call takes arguments
        for (const hit of hits) {
          batch.push(hit);
        }
      },
      { ...options, gzip: isGzipName(name) },
    );
    flush();
    scope.postMessage({ kind: 'done', file, summary, delimiter, ms: performance.now() - started });
  } catch (error) {
    flush();
    const scanError = error instanceof ScanError || error instanceof CancelledError;
    const message = error instanceof Error ? error.message : String(error);
    scope.postMessage({ kind: 'failed', file, message, scanError });
  }
}

scope.addEventListener('message', (event) => {
  void scan(event.data);
});
