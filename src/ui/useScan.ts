import { useCallback, useEffect, useRef, useState } from 'react';
import { LIMITS } from '../core/limits.ts';
import type { FileSummary, Hit } from '../core/scan/scanner.ts';
import { startPool, type PoolHandle } from '../worker/pool.ts';
import type { PoolSpec } from '../worker/protocol.ts';
import type { FileEntry } from './files.ts';

/** A hit with the file it was found in (index into the scanned files). */
export type FoundHit = Hit & { file: number };

export type FileStatus =
  | { state: 'waiting' }
  | { state: 'scanning'; done: number }
  | { state: 'done'; summary: FileSummary; delimiter: string | null }
  | { state: 'failed'; message: string };

export type ScanPhase = 'scanning' | 'done' | 'cancelled' | 'budget';

export interface ScanState {
  phase: ScanPhase;
  /** the files scanned, in their order (natural path order) */
  files: FileEntry[];
  status: FileStatus[];
  hits: FoundHit[];
  spec: PoolSpec;
  /** counts every change of `hits`, of a file's outcome and of `phase` (changed in place): views memoize on it */
  revision: number;
  bytesTotal: number;
  bytesDone: number;
  /** `performance.now()` at the start and, once over, at the end */
  started: number;
  ended: number | null;
}

/** How often the page re-renders while a scan runs. */
const RENDER_INTERVAL_MS = 200;

function bytesRead(status: FileStatus, size: number): number {
  return status.state === 'scanning' ? status.done : status.state === 'waiting' ? 0 : size;
}

/**
 * Runs scans with the worker pool and keeps their state: hits as they arrive, progress per file, failures. The
 * state lives in a ref the workers' callbacks write to; the page re-renders a few times a second, not per message.
 * A new scan, `cancel` or unmounting stops the workers.
 */
export function useScan() {
  const state = useRef<ScanState | null>(null);
  const pool = useRef<PoolHandle | null>(null);
  const [, setVersion] = useState(0);
  const render = useCallback(() => setVersion((version) => version + 1), []);

  const stop = useCallback(
    (phase: ScanPhase) => {
      pool.current?.cancel();
      pool.current = null;
      const current = state.current;
      if (current && current.phase === 'scanning') {
        current.phase = phase;
        current.revision++;
        current.ended = performance.now();
      }
      render();
    },
    [render],
  );

  const start = useCallback(
    (files: FileEntry[], spec: PoolSpec) => {
      pool.current?.cancel();
      const scan: ScanState = {
        phase: 'scanning',
        files,
        status: files.map(() => ({ state: 'waiting' })),
        hits: [],
        spec,
        revision: 0,
        bytesTotal: files.reduce((sum, entry) => sum + entry.file.size, 0),
        bytesDone: 0,
        started: performance.now(),
        ended: null,
      };
      state.current = scan;
      const progress = (file: number, next: FileStatus) => {
        const size = files[file]?.file.size ?? 0;
        scan.bytesDone += bytesRead(next, size) - bytesRead(scan.status[file] as FileStatus, size);
        scan.status[file] = next;
        if (next.state !== 'scanning') {
          scan.revision++;
        }
      };
      pool.current = startPool(
        files.map((entry) => ({ blob: entry.file, name: entry.file.name })),
        spec,
        {},
        {
          onHits(file, hits) {
            for (const hit of hits) {
              scan.hits.push({ ...hit, file });
            }
            scan.revision++;
            if (scan.hits.length > LIMITS.hits) {
              stop('budget');
            }
          },
          onProgress(file, done) {
            progress(file, { state: 'scanning', done });
          },
          onFileDone(file, summary, delimiter) {
            progress(file, { state: 'done', summary, delimiter });
          },
          onFileFailed(file, message) {
            progress(file, { state: 'failed', message });
          },
          onFinished() {
            scan.phase = 'done';
            scan.revision++;
            scan.ended = performance.now();
            pool.current = null;
            render();
          },
        },
      );
      render();
    },
    [render, stop],
  );

  const scanning = state.current?.phase === 'scanning';
  useEffect(() => {
    if (!scanning) {
      return;
    }
    const timer = setInterval(render, RENDER_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [scanning, render]);

  // leaving the page stops the workers
  useEffect(() => () => pool.current?.cancel(), []);

  const clear = useCallback(() => {
    pool.current?.cancel();
    pool.current = null;
    state.current = null;
    render();
  }, [render]);

  return { scan: state.current, start, cancel: () => stop('cancelled'), clear };
}
