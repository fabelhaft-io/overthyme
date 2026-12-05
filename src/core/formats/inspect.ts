import { detectDelimiter, parseRecord } from './csv.ts';
import { decodeRecord, sniffBom } from './encoding.ts';
import { flattenJson } from './jsonl.ts';

/** How much of the start of a file is read to inspect it. */
export const HEAD_BYTES = 64 * 1024;

/** What the start of a file says about it. */
export type Inspection =
  | { format: 'csv'; delimiter: string; columns: string[]; sample: string[][] }
  | { format: 'jsonl'; columns: string[]; sample: Record<string, string>[] }
  /** `reason`: why it can't be scanned (shown to the user) */
  | { format: null; reason: string };

/** The complete lines of a head (the last one may be cut, unless the head is the whole file). */
function headLines(text: string, whole: boolean): string[] {
  const lines = text.split('\n');
  if (!whole) {
    lines.pop();
  }
  return lines.map((line) => line.replace(/\r$/, '')).filter((line) => line.trim() !== '');
}

/**
 * The format, delimiter and columns of a file from its first bytes (`whole`: they are the whole file): JSON Lines
 * if the first line is a JSON object, CSV / TSV if a delimiter splits the first lines evenly. The columns of CSV
 * are its header; of JSON Lines, the paths of the first records.
 */
export function inspectHead(head: Uint8Array, whole: boolean): Inspection {
  const { bom, utf16 } = sniffBom(head);
  if (utf16) {
    return { format: null, reason: 'UTF-16 files are not supported - save the file as UTF-8' };
  }
  if (head.subarray(0, 8192).includes(0)) {
    return { format: null, reason: 'a binary file' };
  }
  const text = decodeRecord(head.subarray(bom)).text;
  const lines = headLines(text, whole);
  const first = lines[0]?.trimStart() ?? '';
  if (first === '') {
    return { format: null, reason: 'an empty file' };
  }
  if (first.startsWith('[')) {
    return { format: null, reason: 'a JSON array - not supported yet (JSON Lines is: one object per line)' };
  }
  if (first.startsWith('{')) {
    const sample: Record<string, string>[] = [];
    for (const line of lines.slice(0, 20)) {
      try {
        sample.push(flattenJson(JSON.parse(line)));
      } catch {
        // a line that isn't complete JSON (a pretty-printed document): judged below
      }
    }
    if (sample.length === 0) {
      return { format: null, reason: 'JSON, but not one object per line (JSON Lines)' };
    }
    const columns = [...new Set(sample.flatMap((record) => Object.keys(record)))];
    return { format: 'jsonl', columns, sample };
  }
  const delimiter = detectDelimiter(lines.slice(0, 20).join('\n') + '\n');
  if (delimiter === null) {
    return { format: null, reason: 'no CSV delimiter found (comma, semicolon, tab or |)' };
  }
  const [header = [], ...rows] = lines.slice(0, 11).map((line) => parseRecord(line, delimiter));
  return { format: 'csv', delimiter, columns: header.map((name) => name.trim()), sample: rows };
}
