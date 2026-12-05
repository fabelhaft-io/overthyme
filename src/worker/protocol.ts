/**
 * Messages between the page and a scan worker (CLAUDE.md, "Worker protocol"). One request type: scan one file. A
 * worker scans one file at a time and is reused for the next; cancelling terminates it.
 */
import type { ReadOptions } from '../core/scan/read.ts';
import type { FileSummary, Hit, ScanSpec } from '../core/scan/scanner.ts';

/** What to look for; `delimiter: null` - each CSV file's own, detected from its first lines. */
export type PoolSpec = Omit<ScanSpec, 'delimiter'> & { delimiter: string | null };

/** page -> worker */
export interface ScanRequest {
  kind: 'scan';
  /** the file's index in the pool's list */
  file: number;
  blob: Blob;
  name: string;
  spec: PoolSpec;
  options: ReadOptions;
}

/** worker -> page; every request ends with `done` or `failed` */
export type ScanEvent =
  /** hits found since the last batch (throttled) */
  | { kind: 'hits'; file: number; hits: Hit[] }
  /** bytes of the file read so far (throttled) */
  | { kind: 'progress'; file: number; done: number }
  | { kind: 'done'; file: number; summary: FileSummary; delimiter: string | null; ms: number }
  /** `scanError`: the file can't be scanned (no key column, UTF-16, ...); otherwise an unexpected error */
  | { kind: 'failed'; file: number; message: string; scanError: boolean };

/** How often hits and progress are posted at most. */
export const POST_INTERVAL_MS = 100;
