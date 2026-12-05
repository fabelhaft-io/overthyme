/**
 * Record boundaries in raw bytes (CLAUDE.md, "Scan"). A record ends at a line feed - unless, in CSV, the line feed
 * is inside a quoted field. Quoted fields are found the way spreadsheet programs read CSV (and deltastic's
 * tokenizer): a quote opens a quoted field only at the start of a field, `""` inside it is an escaped quote, and a
 * quote anywhere else is plain text (`12" vinyl`). Only quotes are visited (`indexOf`), so a file without quotes
 * costs one call per chunk.
 */

const QUOTE = 0x22;
export const LF = 0x0a;

/**
 * The quoted fields of a chunk that starts at a record boundary: pairs of positions (opening quote, closing
 * quote), ascending; an unterminated field (it goes on in the next chunk, or never ends) has `-1` as its close.
 * `final`: the chunk ends the file - a quote as its last byte is then a closing quote, not possibly the first half
 * of an escaped one.
 */
export class QuotedFields {
  private readonly pairs: number[] = [];

  constructor(haystack: Uint8Array, delimiter: number, final: boolean) {
    const pairs = this.pairs;
    const n = haystack.length;
    let at = haystack.indexOf(QUOTE);
    while (at !== -1) {
      const previous = at === 0 ? LF : haystack[at - 1];
      if (previous !== delimiter && previous !== LF) {
        // inside an unquoted field: just text
        at = haystack.indexOf(QUOTE, at + 1);
        continue;
      }
      let close = haystack.indexOf(QUOTE, at + 1);
      for (;;) {
        if (close === -1) {
          pairs.push(at, -1);
          return;
        }
        if (close + 1 < n && haystack[close + 1] === QUOTE) {
          close = haystack.indexOf(QUOTE, close + 2);
          continue;
        }
        if (close + 1 === n && !final) {
          // the next chunk may start with a second quote: undecided, so unterminated for now
          pairs.push(at, -1);
          return;
        }
        break;
      }
      pairs.push(at, close);
      at = haystack.indexOf(QUOTE, close + 1);
    }
  }

  /** Whether the byte at `position` is inside a quoted field (between its quotes). */
  contains(position: number): boolean {
    const pairs = this.pairs;
    // the last pair that opens before `position`
    let low = 0;
    let high = pairs.length / 2 - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if ((pairs[middle * 2] as number) < position) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    if (found < 0) {
      return false;
    }
    const close = pairs[found * 2 + 1] as number;
    return close === -1 || position < close;
  }

  get count(): number {
    return this.pairs.length / 2;
  }
}

/** Finds record boundaries in a chunk: line feeds, skipping those inside quoted fields (if `quoted` is given). */
export class Boundaries {
  private readonly haystack: Uint8Array;
  private readonly quoted: QuotedFields | null;

  constructor(haystack: Uint8Array, quoted: QuotedFields | null) {
    this.haystack = haystack;
    this.quoted = quoted;
  }

  /** Where the record containing `position` starts: after the last record-ending line feed before it, or 0. */
  start(position: number): number {
    const { haystack, quoted } = this;
    let from = position - 1;
    while (from >= 0) {
      const lf = haystack.lastIndexOf(LF, from);
      if (lf === -1) {
        return 0;
      }
      if (!quoted?.contains(lf)) {
        return lf + 1;
      }
      from = lf - 1;
    }
    return 0;
  }

  /** The record-ending line feed at or after `position`, or the chunk's length if there is none. */
  end(position: number): number {
    const { haystack, quoted } = this;
    let from = position;
    for (;;) {
      const lf = haystack.indexOf(LF, from);
      if (lf === -1) {
        return haystack.length;
      }
      if (!quoted?.contains(lf)) {
        return lf;
      }
      from = lf + 1;
    }
  }
}

/**
 * Counts the line feeds in `haystack` from `from` (inclusive) to `to` (exclusive). Four bytes at a time ("SWAR":
 * an exact zero-byte count on the word XOR 0x0a0a0a0a) - twice as fast as an `indexOf` loop in V8 (measured in M1).
 */
export function countLines(haystack: Uint8Array, from: number, to: number): number {
  let count = 0;
  let i = from;
  // bytes up to the first 4-byte aligned position, so the words can be read through a Uint32Array
  while (i < to && (haystack.byteOffset + i) % 4 !== 0) {
    if (haystack[i] === LF) {
      count++;
    }
    i++;
  }
  const words = Math.floor((to - i) / 4);
  if (words > 0) {
    const view = new Uint32Array(haystack.buffer, haystack.byteOffset + i, words);
    for (let w = 0; w < words; w++) {
      const x = (view[w] as number) ^ 0x0a0a0a0a;
      // the high bit of every byte that is zero in x
      const zero = ~(((x & 0x7f7f7f7f) + 0x7f7f7f7f) | x | 0x7f7f7f7f) & 0x80808080;
      if (zero !== 0) {
        count += Math.imul(zero >>> 7, 0x01010101) >>> 24;
      }
    }
    i += words * 4;
  }
  while (i < to) {
    if (haystack[i] === LF) {
      count++;
    }
    i++;
  }
  return count;
}
