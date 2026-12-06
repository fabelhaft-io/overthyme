import { columnName, detectDelimiter, parseRecord } from './csv.ts';
import { decodeRecord, sniffBom } from './encoding.ts';
import { JsonRecords } from './jsonRecords.ts';
import { flattenJson, parseJson } from './jsonl.ts';
import { findRecordElement, parseXmlRecord, XmlRecords, type XmlRecordElement } from './xmlRecords.ts';

/** How much of the start of a file is read to inspect it. */
export const HEAD_BYTES = 64 * 1024;

/** What the start of a file says about it. */
export type Inspection =
  | {
      format: 'csv';
      delimiter: string;
      /** the first row looks like column names (see {@link looksLikeHeader}); the user can say otherwise */
      header: boolean;
      /** the first rows, the header (if any) included */
      rows: string[][];
      /** the column names - the header's, or `Column 1`, `Column 2`, ... without one */
      columns: string[];
      /** the first data rows */
      sample: string[][];
    }
  | { format: 'jsonl' | 'json'; columns: string[]; sample: Record<string, string>[] }
  /** `record`: which elements are the records */
  | { format: 'xml'; columns: string[]; sample: Record<string, string>[]; record: XmlRecordElement }
  /**
   * `reason`: why it can't be scanned (shown to the user); `incomplete`: a longer head might tell (a JSON record
   * larger than the head)
   */
  | { format: null; reason: string; incomplete?: boolean };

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
 * if the first line is a JSON object, a JSON array if it starts with `[` (or is one object around an array), XML if
 * it starts with `<`, CSV / TSV if a delimiter splits the first lines evenly. The columns of CSV are its header (or
 * `Column 1`, ...); of JSON and XML, the paths of the first records. `settle` (XML): take a record element that may
 * be wrong - the head ends inside what may be the first record - instead of asking for a longer head (`incomplete`).
 */
export function inspectHead(head: Uint8Array, whole: boolean, settle = whole): Inspection {
  const { bom, utf16 } = sniffBom(head);
  if (utf16) {
    return { format: null, reason: 'UTF-16 files are not supported - save the file as UTF-8' };
  }
  if (head.subarray(0, 8192).includes(0)) {
    return { format: null, reason: 'a binary file' };
  }
  const text = decodeRecord(head.subarray(bom)).text;
  const start = text.trimStart();
  if (start === '') {
    return { format: null, reason: 'an empty file' };
  }
  if (start.startsWith('[')) {
    return inspectJsonArray(head.subarray(bom), whole);
  }
  if (start.startsWith('<')) {
    return inspectXml(head.subarray(bom), whole, settle);
  }
  const lines = headLines(text, whole);
  if (start.startsWith('{')) {
    // JSON Lines if the first line is a complete object (a pretty-printed document's first line is just "{")
    const sample: Record<string, string>[] = [];
    for (const line of lines.slice(0, 20)) {
      try {
        sample.push(flattenJson(parseJson(line)));
      } catch {
        if (sample.length === 0) {
          break;
        }
        // a broken line further down: the scan counts it as unparsable
      }
    }
    if (sample.length === 0) {
      return inspectJsonArray(head.subarray(bom), whole);
    }
    // the whole file one object: an array of records in it, if there is one, else one line of JSON Lines
    if (whole && lines.length === 1) {
      const array = inspectJsonArray(head.subarray(bom), whole);
      if (array.format !== null) {
        return array;
      }
    }
    return { format: 'jsonl', columns: columnsOf(sample), sample };
  }
  const delimiter = detectDelimiter(lines.slice(0, 20).join('\n') + '\n');
  if (delimiter === null) {
    return { format: null, reason: 'no CSV delimiter found (comma, semicolon, tab or |)' };
  }
  const rows = lines.slice(0, 11).map((line) => parseRecord(line, delimiter));
  const header = looksLikeHeader(rows[0] ?? []);
  return { format: 'csv', delimiter, header, rows, ...csvLayout(rows, header) };
}

/** Column names and data rows of a CSV file's first `rows`, with the first one as header or as data. */
export function csvLayout(rows: readonly string[][], header: boolean): { columns: string[]; sample: string[][] } {
  if (header) {
    const [names = [], ...sample] = rows;
    return { columns: names.map((name) => name.trim()), sample };
  }
  const width = Math.max(0, ...rows.map((row) => row.length));
  return { columns: Array.from({ length: width }, (_, index) => columnName(index)), sample: [...rows] };
}

/**
 * Whether a CSV file's first row looks like column names: not if a value in it looks like data - a number
 * (`4711`, `2,49`, `-1.5`) or a date (`2026-03-14`, `14.03.2026`, `3/14/2026`). Column names hardly ever do; a
 * header of names only can't be told from a row of text, so that counts as a header.
 */
export function looksLikeHeader(first: readonly string[]): boolean {
  return !first.some((cell) => {
    const value = cell.trim();
    return (
      /^[-+]?(\d+([.,]\d+)*|[.,]\d+)$/.test(value) || /^\d{4}-\d{2}-\d{2}|^\d{1,2}[./]\d{1,2}[./]\d{2,4}/.test(value)
    );
  });
}

function columnsOf(sample: readonly Record<string, string>[]): string[] {
  return [...new Set(sample.flatMap((record) => Object.keys(record)))];
}

/** A JSON file with an array of records: the first records that are complete in the head. */
function inspectJsonArray(bytes: Uint8Array, whole: boolean): Inspection {
  const walker = new JsonRecords();
  let records: number[];
  try {
    records = walker.walk(bytes, null, false).records;
  } catch (error) {
    return { format: null, reason: error instanceof Error ? error.message : String(error) };
  }
  const sample: Record<string, string>[] = [];
  for (let index = 0; index < records.length && sample.length < 20; index += 2) {
    try {
      sample.push(flattenJson(parseJson(decodeRecord(bytes.subarray(records[index], records[index + 1])).text)));
    } catch {
      // not valid JSON: the scan counts such records as unparsable
    }
  }
  if (sample.length > 0) {
    return { format: 'json', columns: columnsOf(sample), sample };
  }
  if (!whole) {
    return { format: null, reason: 'no complete JSON record at the start of the file', incomplete: true };
  }
  return {
    format: null,
    reason:
      walker.level < 0 ? 'JSON, but no array of objects (records) in it' : 'JSON, but its records are not valid JSON',
  };
}

/**
 * An XML file: which elements are its records, and the first records that are complete in the head. `settle`: take
 * a doubtful record element (see {@link findRecordElement}) instead of asking for a longer head.
 */
function inspectXml(bytes: Uint8Array, whole: boolean, settle: boolean): Inspection {
  const found = findRecordElement(bytes, whole);
  if (found !== null && found.doubtful && !settle) {
    return { format: null, reason: 'no complete XML record at the start of the file', incomplete: true };
  }
  const record = found?.record ?? null;
  if (record === null) {
    return whole
      ? { format: null, reason: 'XML, but no repeated elements (records) in it' }
      : { format: null, reason: 'no complete XML record at the start of the file', incomplete: true };
  }
  const { records } = new XmlRecords(record).walk(bytes, null, false);
  const sample: Record<string, string>[] = [];
  for (let index = 0; index < records.length && sample.length < 20; index += 2) {
    try {
      sample.push(parseXmlRecord(decodeRecord(bytes.subarray(records[index], records[index + 1])).text));
    } catch {
      // not well-formed: the scan counts such records as unparsable
    }
  }
  if (sample.length > 0) {
    return { format: 'xml', columns: columnsOf(sample), sample, record };
  }
  return whole
    ? { format: null, reason: `XML, but its <${record.name}> records are not well-formed` }
    : { format: null, reason: 'no complete XML record at the start of the file', incomplete: true };
}
