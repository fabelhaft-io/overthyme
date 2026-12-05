/**
 * The prefilter (CLAUDE.md, "Scan"): byte patterns searched in raw chunks, without decoding them. A pattern is
 * searched by one of its bytes, the **anchor** - the byte that is rarest in the file's first chunk - with
 * `Uint8Array.indexOf` (a fast native scan), and compared in full where the anchor turns up. Anchoring on a rare
 * byte keeps false starts few: the first byte of `4711` is a digit, which a numeric CSV is full of.
 */

/** A byte pattern to find; `value`: the index of the key value it stands for. */
export interface Pattern {
  readonly bytes: Uint8Array;
  readonly value: number;
  /** index of the anchor byte in `bytes` */
  readonly anchor: number;
}

/** How often each byte value occurs in a sample. */
export function byteFrequencies(sample: Uint8Array): Uint32Array {
  const counts = new Uint32Array(256);
  for (let i = 0; i < sample.length; i++) {
    const byte = sample[i] as number;
    counts[byte] = (counts[byte] as number) + 1;
  }
  return counts;
}

/** The index of the byte of `bytes` that is rarest by `frequencies` (the first of equally rare ones). */
export function rarestByte(bytes: Uint8Array, frequencies: Uint32Array): number {
  let best = 0;
  let bestCount = Infinity;
  for (let i = 0; i < bytes.length; i++) {
    const count = frequencies[bytes[i] as number] as number;
    if (count < bestCount) {
      best = i;
      bestCount = count;
    }
  }
  return best;
}

/** Whether `bytes` occur in `haystack` at `start`. */
function matchesAt(haystack: Uint8Array, start: number, bytes: Uint8Array): boolean {
  if (start < 0 || start + bytes.length > haystack.length) {
    return false;
  }
  for (let k = 0; k < bytes.length; k++) {
    if (haystack[start + k] !== bytes[k]) {
      return false;
    }
  }
  return true;
}

/** Pushes the start of every occurrence of `pattern` in `haystack` onto `out` (ascending; overlaps included). */
export function findAll(haystack: Uint8Array, pattern: Pattern, out: number[]): void {
  const { bytes, anchor } = pattern;
  const anchorByte = bytes[anchor] as number;
  for (let at = haystack.indexOf(anchorByte, anchor); at !== -1; at = haystack.indexOf(anchorByte, at + 1)) {
    const start = at - anchor;
    if (matchesAt(haystack, start, bytes)) {
      out.push(start);
    }
  }
}
