/**
 * Text encodings of input files: UTF-8 (with or without a byte order mark) and windows-1252, the usual encoding of
 * exports from older Windows programs. UTF-16 files are reported as not supported: their line feeds are two bytes,
 * which the byte-level scan doesn't handle.
 */

export type Encoding = 'utf-8' | 'windows-1252';

/** What the first bytes of a file say: a byte order mark (and how long it is), or UTF-16. */
export function sniffBom(head: Uint8Array): { bom: number; utf16: boolean } {
  if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) {
    return { bom: 3, utf16: false };
  }
  if ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) {
    return { bom: 2, utf16: true };
  }
  return { bom: 0, utf16: false };
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
const windows1252 = new TextDecoder('windows-1252');

/**
 * Decodes the bytes of one record: strictly as UTF-8, else as windows-1252 (which decodes any byte). Returns the
 * encoding that worked, so a file can be reported as windows-1252.
 */
export function decodeRecord(bytes: Uint8Array): { text: string; encoding: Encoding } {
  try {
    return { text: utf8.decode(bytes), encoding: 'utf-8' };
  } catch {
    return { text: windows1252.decode(bytes), encoding: 'windows-1252' };
  }
}

/** windows-1252 bytes 0x80-0x9f: the characters they stand for (undefined bytes left out). */
const WINDOWS_1252_HIGH: Record<number, number> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

/** `text` in windows-1252, or null if it has a character windows-1252 can't represent. */
export function encodeWindows1252(text: string): Uint8Array | null {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) {
      bytes[i] = code;
    } else {
      const byte = WINDOWS_1252_HIGH[code];
      if (byte === undefined) {
        return null;
      }
      bytes[i] = byte;
    }
  }
  return bytes;
}
