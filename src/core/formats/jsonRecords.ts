/**
 * The records of a JSON file that holds one large array of objects (CLAUDE.md, "Scan"): the objects of the first
 * array of objects in the file - `[{...}, {...}]`, or `{"items": [{...}, {...}]}` with a wrapper around it - found
 * by following the structure byte by byte (strings, escapes, nesting), with the state carried from one chunk to
 * the next. Only the structure is followed here; the records the prefilter points into are parsed by the scanner.
 */

/** Deeper nesting than this ends the scan with an error (it is no array of records then). */
export const MAX_DEPTH = 1024;

const ARRAY = 1;
const OBJECT = 2;

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_BRACE = 0x7b;
const CLOSE_BRACE = 0x7d;
const OPEN_BRACKET = 0x5b;
const CLOSE_BRACKET = 0x5d;

export interface WalkResult {
  /** start / end pairs (end exclusive) of the complete records that hold a candidate position (or of all) */
  records: number[];
  /** the first complete record of the file, if asked for and it ended in this buffer */
  first: [number, number] | null;
  /** the start of the record still open at the end of the buffer, or -1 */
  open: number;
}

export class JsonRecords {
  /** the depth at which records open (the number of containers around them), -1 until the first is seen */
  level = -1;
  private depth = 0;
  private inString = false;
  /** the previous buffer ended with a backslash inside a string: the next byte is escaped */
  private escaped = false;
  /** the kind of container (ARRAY / OBJECT) open at each depth */
  private readonly stack = new Uint8Array(MAX_DEPTH);
  private firstFound = false;

  /**
   * Follows `buffer`, which continues where the last call stopped - or, after {@link rewind}, starts with the
   * record that was open. `candidates`: prefilter positions in the buffer, ascending; the records that hold one are
   * returned (null: every record). Throws a `RangeError` for nesting deeper than {@link MAX_DEPTH}.
   */
  walk(buffer: Uint8Array, candidates: readonly number[] | null, wantFirst: boolean): WalkResult {
    const all = candidates === null;
    const positions = candidates ?? [];
    const stack = this.stack;
    const records: number[] = [];
    let first: [number, number] | null = null;
    let depth = this.depth;
    let inString = this.inString;
    let level = this.level;
    let recordStart = -1;
    let next = 0;
    let candidate = positions.length > 0 ? (positions[0] as number) : Infinity;
    const length = buffer.length;
    let p = 0;
    // the buffer ends inside a string with a backslash: the next buffer's first byte is escaped
    let escapedAtEnd = false;
    if (inString) {
      // the last buffer ended inside a string: to its closing quote first
      for (p = this.escaped ? 1 : 0; p < length; p++) {
        const c = buffer[p] as number;
        if (c === QUOTE) {
          inString = false;
          p++;
          break;
        }
        if (c === BACKSLASH) {
          p++;
        }
      }
      escapedAtEnd = inString && p > length;
    }
    // the byte values inline, every byte below `[` but the quote skipped with one comparison, strings in an inner
    // loop: measured ~550 MB/s on one core on pretty-printed records (a state flag per byte: ~320 here, a lookup
    // table or skipping strings with indexOf: slower), so with a worker per file the scan stays near disk speed.
    // A string still open from the last buffer goes on to this buffer's end: then nothing else to follow.
    for (p = inString ? length : p; p < length; p++) {
      let c = buffer[p] as number;
      if (c < OPEN_BRACKET) {
        if (c === QUOTE) {
          for (p++; p < length; p++) {
            c = buffer[p] as number;
            if (c === QUOTE) {
              break;
            }
            if (c === BACKSLASH) {
              p++;
            }
          }
          if (p >= length) {
            // no closing quote: the string goes on in the next buffer
            inString = true;
            escapedAtEnd = p > length;
            break;
          }
        }
        continue;
      }
      if (c === OPEN_BRACE) {
        if (depth > 0 && stack[depth - 1] === ARRAY && (depth === level || level < 0)) {
          level = depth;
          recordStart = p;
        }
        if (depth >= MAX_DEPTH) {
          throw new RangeError(`nested deeper than ${MAX_DEPTH} levels`);
        }
        stack[depth++] = OBJECT;
      } else if (c === OPEN_BRACKET) {
        if (depth >= MAX_DEPTH) {
          throw new RangeError(`nested deeper than ${MAX_DEPTH} levels`);
        }
        stack[depth++] = ARRAY;
      } else if (c === CLOSE_BRACE || c === CLOSE_BRACKET) {
        if (depth > 0) {
          depth--;
        }
        if (depth === level && recordStart >= 0) {
          const end = p + 1;
          if (!this.firstFound) {
            this.firstFound = true;
            if (wantFirst) {
              first = [recordStart, end];
            }
          }
          while (candidate < recordStart) {
            candidate = next + 1 < positions.length ? (positions[++next] as number) : Infinity;
          }
          if (all || candidate < end) {
            records.push(recordStart, end);
            while (candidate < end) {
              candidate = next + 1 < positions.length ? (positions[++next] as number) : Infinity;
            }
          }
          recordStart = -1;
        }
      }
    }
    this.depth = depth;
    this.inString = inString;
    this.level = level;
    this.escaped = escapedAtEnd;
    return { records, first, open: recordStart };
  }

  /**
   * The next buffer starts with the record that was open (it is read again): the state goes back to just before
   * its `{`. The containers around it are the same, so the stack below its depth still holds.
   */
  rewind(): void {
    this.depth = this.level;
    this.inString = false;
    this.escaped = false;
  }
}
