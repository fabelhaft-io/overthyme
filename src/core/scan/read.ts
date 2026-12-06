import { HEAD_BYTES, inspectHead, type Inspection } from '../formats/inspect.ts';
import type { TaskContext } from '../model/task.ts';
import { FileScanner, type FileSummary, type Hit, type ScannerOptions, type ScanSpec } from './scanner.ts';

/** How a file's bytes are read (measured in M1, see CLAUDE.md "Limits & performance"). */
export type ReadMode = 'slice' | 'stream';

export interface ReadOptions extends Partial<ScannerOptions> {
  /** `slice`: `blob.slice().arrayBuffer()` per chunk; `stream`: `blob.stream()` (needed for gzip) */
  mode?: ReadMode;
  /** unpack with `DecompressionStream('gzip')` while reading (implies `stream`) */
  gzip?: boolean;
  /** bytes per `slice` read */
  readSize?: number;
}

export const DEFAULT_READ_SIZE = 16 << 20;

/** Whether a file name says it is gzip-compressed. */
export function isGzipName(name: string): boolean {
  return /\.gz$/i.test(name);
}

/** The chunks of a blob as a stream (optionally gunzipped), with how many bytes of the blob have been read. */
async function* streamChunks(blob: Blob, gzip: boolean): AsyncGenerator<{ bytes: Uint8Array; read: number }> {
  let read = 0;
  let stream: ReadableStream<Uint8Array> = blob.stream().pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.length;
        controller.enqueue(chunk);
      },
    }),
  );
  if (gzip) {
    stream = stream.pipeThrough(new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>);
  }
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      yield { bytes: value, read };
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Scans a whole file: reads it chunk by chunk into a {@link FileScanner}, passes hits on as they are found and
 * reports progress in bytes of the file (`phase` 'scan'). Throws a `ScanError` for a file that can't be scanned.
 */
export async function scanBlob(
  blob: Blob,
  spec: ScanSpec,
  ctx: TaskContext,
  onHits: (hits: Hit[]) => void,
  options: ReadOptions = {},
): Promise<FileSummary> {
  const scanner = new FileScanner(spec, options);
  const report = (hits: Hit[]) => {
    if (hits.length > 0) {
      onHits(hits);
    }
  };
  if (!options.gzip && (options.mode ?? 'slice') === 'slice') {
    // read at the scanner's resume position: the incomplete record at a chunk's end is read again with the next
    // chunk instead of being copied in front of it; a record longer than a chunk doubles the read size
    let size = options.readSize ?? DEFAULT_READ_SIZE;
    while (scanner.resumeAt < blob.size) {
      const at = scanner.resumeAt;
      const bytes = new Uint8Array(await blob.slice(at, at + size).arrayBuffer());
      const final = at + bytes.length >= blob.size;
      report(scanner.feed(bytes, final));
      if (final) {
        break;
      }
      if (scanner.resumeAt === at) {
        size *= 2;
      }
      ctx.progress('scan', scanner.resumeAt, blob.size);
      await ctx.checkpoint();
    }
    ctx.progress('scan', blob.size, blob.size);
    return scanner.summary();
  }
  for await (const { bytes, read } of streamChunks(blob, options.gzip ?? false)) {
    report(scanner.push(bytes));
    ctx.progress('scan', read, blob.size);
    await ctx.checkpoint();
  }
  report(scanner.finish());
  ctx.progress('scan', blob.size, blob.size);
  return scanner.summary();
}

/** The first `bytes` bytes of a file (unpacked, for gzip); `whole`: that is all of it. */
export async function readHead(
  blob: Blob,
  gzip: boolean,
  bytes = HEAD_BYTES,
): Promise<{ head: Uint8Array; whole: boolean }> {
  if (!gzip) {
    return { head: new Uint8Array(await blob.slice(0, bytes).arrayBuffer()), whole: blob.size <= bytes };
  }
  const parts: Uint8Array[] = [];
  let length = 0;
  let whole = true;
  const chunks = streamChunks(blob, true);
  try {
    for await (const { bytes: chunk } of chunks) {
      parts.push(chunk);
      length += chunk.length;
      if (length >= bytes) {
        whole = false;
        break;
      }
    }
  } catch (error) {
    // a broken or cut gzip stream: what was unpacked is still a head to look at
    if (length === 0) {
      throw error;
    }
  } finally {
    await chunks.return(undefined);
  }
  const head = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    head.set(part, at);
    at += part.length;
  }
  return { head: head.subarray(0, bytes), whole };
}

/**
 * Inspects a file from its head (format, delimiter, columns). A JSON or XML record larger than the head: read again
 * with a longer one, up to {@link MAX_HEAD_BYTES}.
 */
export async function inspectFile(blob: Blob, name: string): Promise<Inspection> {
  for (let bytes = HEAD_BYTES; ; bytes *= 16) {
    const { head, whole } = await readHead(blob, isGzipName(name), bytes);
    // XML: a record element that may be inside a large first record is checked once with a longer head
    const inspection = inspectHead(head, whole, whole || bytes > HEAD_BYTES);
    if (inspection.format !== null || !inspection.incomplete) {
      return inspection;
    }
    if (bytes * 16 > MAX_HEAD_BYTES) {
      return {
        format: null,
        reason: inspection.reason.replace('at the start of the file', `in the first ${bytes >> 20} MB`),
      };
    }
  }
}

/** The longest head read to inspect a file. */
export const MAX_HEAD_BYTES = 16 << 20;
