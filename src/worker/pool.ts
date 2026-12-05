/**
 * The scan pool on the page (CLAUDE.md, "Scan"): a few workers, each scanning one file at a time, the largest files
 * first so the last one to finish isn't a big one. It collects nothing itself: hits, progress and results go to the
 * callbacks as they arrive. Cancelling terminates the workers, which frees their memory at once.
 */
import type { ReadOptions } from '../core/scan/read.ts';
import type { FileSummary, Hit } from '../core/scan/scanner.ts';
import type { PoolSpec, ScanEvent, ScanRequest } from './protocol.ts';
import ScanWorker from './scan.ts?worker&inline';

export interface PoolCallbacks {
  onHits(file: number, hits: Hit[]): void;
  /** bytes read of the file so far */
  onProgress(file: number, done: number): void;
  onFileDone(file: number, summary: FileSummary, delimiter: string | null): void;
  onFileFailed(file: number, message: string): void;
  /** every file is done or failed (not called after `cancel`) */
  onFinished(): void;
}

export interface PoolHandle {
  cancel(): void;
}

/** Workers for a pool: one per core but one (the page needs one too), at least 1, at most 8 (measured in M1). */
export function poolSize(files: number): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(8, cores - 1, files));
}

export function startPool(
  blobs: readonly { blob: Blob; name: string }[],
  spec: PoolSpec,
  options: ReadOptions,
  callbacks: PoolCallbacks,
  size = poolSize(blobs.length),
): PoolHandle {
  const queue = blobs.map((_, index) => index).sort((a, b) => (blobs[b]?.blob.size ?? 0) - (blobs[a]?.blob.size ?? 0));
  const workers: Worker[] = [];
  let open = blobs.length;
  let cancelled = false;

  const finishOne = () => {
    open--;
    if (open === 0 && !cancelled) {
      for (const worker of workers) {
        worker.terminate();
      }
      callbacks.onFinished();
    }
  };

  /** the file each worker is scanning */
  const current = new Map<Worker, number>();

  const next = (worker: Worker) => {
    const file = queue.shift();
    if (file === undefined) {
      current.delete(worker);
      return;
    }
    current.set(worker, file);
    const { blob, name } = blobs[file] as { blob: Blob; name: string };
    const request: ScanRequest = { kind: 'scan', file, blob, name, spec, options };
    worker.postMessage(request);
  };

  const spawn = () => {
    const worker = new ScanWorker();
    workers.push(worker);
    worker.onmessage = (event: MessageEvent<ScanEvent>) => {
      if (cancelled) {
        return;
      }
      const message = event.data;
      switch (message.kind) {
        case 'hits':
          callbacks.onHits(message.file, message.hits);
          break;
        case 'progress':
          callbacks.onProgress(message.file, message.done);
          break;
        case 'done':
          callbacks.onFileDone(message.file, message.summary, message.delimiter);
          next(worker);
          finishOne();
          break;
        case 'failed':
          callbacks.onFileFailed(message.file, message.message);
          next(worker);
          finishOne();
          break;
      }
    };
    worker.onerror = (event) => {
      // a crashed worker (out of memory, a bug): its file fails, a fresh worker goes on with the queue
      event.preventDefault();
      worker.terminate();
      const file = current.get(worker);
      current.delete(worker);
      if (cancelled || file === undefined) {
        return;
      }
      callbacks.onFileFailed(file, event.message || 'the scan crashed');
      if (queue.length > 0) {
        spawn();
      }
      finishOne();
    };
    next(worker);
  };

  for (let i = 0; i < Math.min(size, blobs.length); i++) {
    spawn();
  }
  if (blobs.length === 0) {
    queueMicrotask(() => callbacks.onFinished());
  }

  return {
    cancel() {
      cancelled = true;
      for (const worker of workers) {
        worker.terminate();
      }
    },
  };
}
