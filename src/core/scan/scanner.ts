import { columnName, parseRecord } from '../formats/csv.ts';
import { decodeRecord, sniffBom, type Encoding } from '../formats/encoding.ts';
import { flattenJson, parseJson } from '../formats/jsonl.ts';
import { byteFrequencies, findAll, type Pattern } from './find.ts';
import { JsonRecords } from '../formats/jsonRecords.ts';
import { parseXmlRecord, XmlRecords, type XmlRecordElement } from '../formats/xmlRecords.ts';
import { buildPatterns, type RecordFormat } from './patterns.ts';
import { Boundaries, countLines, QuotedFields } from './records.ts';

/** What to look for in a file. */
export interface ScanSpec {
  format: RecordFormat;
  /** CSV only: the field delimiter (one character) */
  delimiter: string;
  /** the key column (CSV: its name in the header) or path (JSON: `a.b`) */
  keyField: string;
  /** the key values (trimmed, distinct, not empty); a hit names its value by index */
  values: string[];
  /** the timestamp column or path, if any: its value in the file's first record is reported */
  timestampField: string | null;
  /** CSV: false - the first row is data, the columns are `Column 1`, `Column 2`, ... (default: a header) */
  header?: boolean;
  /** XML (required): which elements are the records, as the file's inspection found them */
  xmlRecord?: XmlRecordElement;
}

/** A record whose key field equals one of the values. */
export interface Hit {
  /** index into `ScanSpec.values` */
  value: number;
  /** 1-based line where the record starts */
  line: number;
  /** byte offset of the record in the file (after decompression, for a compressed file) */
  offset: number;
  /** the record's fields by column name / path */
  fields: Record<string, string>;
}

/** What was learned about a file besides its hits. */
export interface FileSummary {
  /** CSV: the header; JSON and XML: the paths seen in hits, in order of appearance */
  columns: string[];
  encoding: Encoding;
  /** lines read */
  lines: number;
  /** bytes read (decompressed) */
  bytes: number;
  /** the timestamp field of the first data record, if asked for and present */
  firstTimestamp: string | null;
  /** records that matched the prefilter but could not be parsed (JSON, XML; also a record cut off at the end) */
  unparsable: number;
}

/** A file that can't be scanned at all: no key column, UTF-16, a record that never ends. */
export class ScanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScanError';
  }
}

export interface ScannerOptions {
  /** bytes collected before a chunk is processed */
  chunkSize: number;
  /** a record longer than this ends the scan of the file with an error */
  maxRecordBytes: number;
}

export const DEFAULT_SCANNER_OPTIONS: ScannerOptions = { chunkSize: 16 << 20, maxRecordBytes: 64 << 20 };

const EMPTY = new Uint8Array(0);

/**
 * Scans one file for the records of the key values (CLAUDE.md, "Scan"): bytes go in with `push` (any chunk sizes;
 * they are collected to `chunkSize`), hits come out. Each chunk starts at a record boundary; the incomplete record
 * at its end is carried over to the next one. Only around a prefilter match is a record cut out, decoded and
 * parsed; everything else stays raw bytes.
 */
export class FileScanner {
  private readonly spec: ScanSpec;
  private readonly options: ScannerOptions;
  private readonly delimiter: number;
  private readonly valueIndex: Map<string, number>;

  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  /** the bytes not processed yet; they start at a record boundary */
  private carry: Uint8Array = EMPTY;
  /** file offset of `carry[0]` */
  private carryOffset = 0;
  /** line feeds before `carry[0]` */
  private carryLines = 0;
  private started = false;
  private patterns: Pattern[] | null = null;
  /** CSV: the header, once read; JSON Lines: the paths seen */
  private columns: string[] | null = null;
  private firstRecordSeen = false;
  private firstTimestamp: string | null = null;
  private encoding: Encoding = 'utf-8';
  private unparsable = 0;
  /** the file's last byte was a line feed (the last line is then complete, not one more) */
  private endsWithLF = false;
  private readonly jsonColumns = new Set<string>();
  /** JSON arrays and XML: the structure, followed across chunks */
  private readonly walker: JsonRecords | XmlRecords | null;

  constructor(spec: ScanSpec, options: Partial<ScannerOptions> = {}) {
    this.spec = spec;
    this.options = { ...DEFAULT_SCANNER_OPTIONS, ...options };
    this.delimiter = spec.delimiter.charCodeAt(0);
    this.valueIndex = new Map(spec.values.map((value, index) => [value, index]));
    if (spec.format === 'xml' && !spec.xmlRecord) {
      throw new Error('an XML scan needs the record element');
    }
    this.walker =
      spec.format === 'json'
        ? new JsonRecords()
        : spec.xmlRecord && spec.format === 'xml'
          ? new XmlRecords(spec.xmlRecord)
          : null;
  }

  /** Adds bytes; returns the hits in what could be processed so far. */
  push(chunk: Uint8Array): Hit[] {
    if (chunk.length === 0) {
      return [];
    }
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    return this.carry.length + this.pendingBytes >= this.options.chunkSize ? this.process(this.take(), false) : [];
  }

  /** Processes the rest: call once, after the last `push`. */
  finish(): Hit[] {
    return this.process(this.take(), true);
  }

  /**
   * The file offset where the bytes not processed yet begin (the start of the incomplete last record). A reader
   * that can read at any offset (`blob.slice`) continues there with {@link feed}, instead of having the carried
   * bytes copied in front of the next chunk.
   */
  get resumeAt(): number {
    return this.carryOffset;
  }

  /**
   * Processes `chunk`, which must start at {@link resumeAt} (the carried bytes are dropped: they are in `chunk`
   * again). `final`: the chunk ends the file. Not to be mixed with `push`.
   */
  feed(chunk: Uint8Array, final: boolean): Hit[] {
    this.carry = EMPTY;
    return this.process(chunk, final);
  }

  summary(): FileSummary {
    return {
      columns: this.spec.format === 'csv' ? (this.columns ?? []) : [...this.jsonColumns],
      encoding: this.encoding,
      lines: this.carryLines + (this.carryOffset > 0 && !this.endsWithLF ? 1 : 0),
      bytes: this.carryOffset + this.carry.length,
      firstTimestamp: this.firstTimestamp,
      unparsable: this.unparsable,
    };
  }

  private take(): Uint8Array {
    const parts = this.carry.length > 0 ? [this.carry, ...this.pending] : this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    if (parts.length === 1) {
      return parts[0] as Uint8Array;
    }
    let length = 0;
    for (const part of parts) {
      length += part.length;
    }
    const buffer = new Uint8Array(length);
    let at = 0;
    for (const part of parts) {
      buffer.set(part, at);
      at += part.length;
    }
    return buffer;
  }

  private process(chunk: Uint8Array, final: boolean): Hit[] {
    let buffer = chunk;
    if (!this.started) {
      if (buffer.length < 4 && !final) {
        this.carry = buffer;
        return [];
      }
      const { bom, utf16 } = sniffBom(buffer);
      if (utf16) {
        throw new ScanError('UTF-16 files are not supported - save the file as UTF-8');
      }
      buffer = buffer.subarray(bom);
      this.carryOffset += bom;
      this.started = true;
    }
    if (this.patterns === null) {
      this.patterns = buildPatterns(this.spec.values, this.spec.format, byteFrequencies(buffer.subarray(0, 1 << 20)));
    }
    if (this.walker) {
      return this.processWalked(buffer, final, this.walker, this.patterns);
    }

    const csv = this.spec.format === 'csv';
    const quoted = csv ? new QuotedFields(buffer, this.delimiter, final) : null;
    const boundaries = new Boundaries(buffer, quoted);
    // complete records end before `limit`; the rest waits for more bytes
    const limit = final ? buffer.length : boundaries.start(buffer.length);
    let dataStart = 0;
    let counted = 0;
    let lines = this.carryLines;

    if (csv && this.columns === null && this.spec.header === false) {
      // no header: every row is data, the columns named by position
      this.columns = [];
    } else if (csv && this.columns === null) {
      const headerEnd = boundaries.end(0);
      if (headerEnd >= limit && !final) {
        this.keep(buffer, 0);
        return [];
      }
      this.columns = parseRecord(this.decode(buffer.subarray(0, headerEnd)), this.spec.delimiter).map((name) =>
        name.trim(),
      );
      if (!this.columns.includes(this.spec.keyField)) {
        throw new ScanError(`no column "${this.spec.keyField}"`);
      }
      dataStart = Math.min(headerEnd + 1, buffer.length);
    }

    if (!this.firstRecordSeen && dataStart < limit) {
      this.firstRecordSeen = true;
      if (this.spec.timestampField !== null) {
        const fields = this.parse(buffer.subarray(dataStart, boundaries.end(dataStart)));
        this.firstTimestamp = fields?.[this.spec.timestampField] ?? null;
      }
    }

    const region = buffer.subarray(0, limit);
    const positions: number[] = [];
    for (const pattern of this.patterns) {
      findAll(region, pattern, positions);
    }
    positions.sort((a, b) => a - b);

    const hits: Hit[] = [];
    let previousStart = -1;
    for (const position of positions) {
      if (position < dataStart) {
        continue;
      }
      const start = boundaries.start(position);
      if (start === previousStart) {
        continue;
      }
      previousStart = start;
      const end = Math.min(boundaries.end(start), limit);
      lines += countLines(buffer, counted, start);
      counted = start;
      const fields = this.parse(buffer.subarray(start, end));
      if (fields === null) {
        continue;
      }
      const key = fields[this.spec.keyField];
      const value = key === undefined ? undefined : this.valueIndex.get(key.trim());
      if (value === undefined) {
        continue;
      }
      if (!csv) {
        for (const column of Object.keys(fields)) {
          this.jsonColumns.add(column);
        }
      }
      hits.push({ value, line: lines + 1, offset: this.carryOffset + start, fields });
    }
    lines += countLines(buffer, counted, limit);
    this.carryLines = lines;
    if (final && buffer.length > 0) {
      this.endsWithLF = buffer[buffer.length - 1] === 0x0a;
    }
    this.keep(buffer, limit);
    return hits;
  }

  /**
   * A chunk of a JSON array or an XML file: the structure is followed through all of it (records can span lines,
   * and braces inside strings or tags inside comments don't count), and only the records that hold a prefilter
   * match are parsed. A record (or XML markup) still open at the end is read again with the next chunk, from its
   * start.
   */
  private processWalked(
    buffer: Uint8Array,
    final: boolean,
    walker: JsonRecords | XmlRecords,
    patterns: Pattern[],
  ): Hit[] {
    const positions: number[] = [];
    for (const pattern of patterns) {
      findAll(buffer, pattern, positions);
    }
    positions.sort((a, b) => a - b);
    let walked;
    try {
      // the walker reports the file's first record once
      walked = walker.walk(buffer, positions, this.spec.timestampField !== null);
    } catch (error) {
      throw error instanceof RangeError ? new ScanError(`${error.message} - is it really an array of records?`) : error;
    }
    const { records, first, open } = walked;
    if (first && this.spec.timestampField !== null) {
      const fields = this.parse(buffer.subarray(first[0], first[1]));
      this.firstTimestamp = fields?.[this.spec.timestampField] ?? null;
    }
    const limit = open >= 0 && !final ? open : buffer.length;
    if (open >= 0 && !final) {
      walker.rewind();
    }
    let lines = this.carryLines;
    let counted = 0;
    const hits: Hit[] = [];
    for (let index = 0; index < records.length; index += 2) {
      const start = records[index] as number;
      lines += countLines(buffer, counted, start);
      counted = start;
      const fields = this.parse(buffer.subarray(start, records[index + 1]));
      const key = fields?.[this.spec.keyField];
      const value = key === undefined ? undefined : this.valueIndex.get(key.trim());
      if (fields === null || value === undefined) {
        continue;
      }
      for (const column of Object.keys(fields)) {
        this.jsonColumns.add(column);
      }
      hits.push({ value, line: lines + 1, offset: this.carryOffset + start, fields });
    }
    lines += countLines(buffer, counted, limit);
    this.carryLines = lines;
    if (final) {
      if (walker instanceof JsonRecords && walker.level < 0) {
        throw new ScanError('no array of objects found - the records of a JSON file must be objects in an array');
      }
      if (walker instanceof XmlRecords && !walker.seen) {
        throw new ScanError(`no <${this.spec.xmlRecord?.name ?? ''}> records found`);
      }
      if (walker instanceof JsonRecords ? open >= 0 : walker.openRecord) {
        // the file ends inside a record: cut off
        this.unparsable++;
      }
      this.endsWithLF = buffer.length > 0 && buffer[buffer.length - 1] === 0x0a;
    }
    this.keep(buffer, limit);
    return hits;
  }

  /** Keeps `buffer[from..]` for the next chunk (a copy, so the large buffer can be freed). */
  private keep(buffer: Uint8Array, from: number): void {
    this.carryOffset += from;
    this.carry = from >= buffer.length ? EMPTY : buffer.slice(from);
    if (this.carry.length > this.options.maxRecordBytes) {
      throw new ScanError(
        `a record longer than ${Math.round(this.options.maxRecordBytes / 1e6)} MB - is the file really ${
          {
            csv: 'CSV',
            json: 'an array of JSON records',
            jsonl: 'JSON Lines',
            xml: 'XML',
          }[this.spec.format]
        }?`,
      );
    }
  }

  private decode(bytes: Uint8Array): string {
    const { text, encoding } = decodeRecord(bytes);
    if (encoding !== 'utf-8') {
      this.encoding = encoding;
    }
    return text;
  }

  /** A record's fields by name, or null if it can't be parsed (counted). */
  private parse(bytes: Uint8Array): Record<string, string> | null {
    const text = this.decode(bytes);
    if (this.spec.format !== 'csv') {
      try {
        return this.spec.format === 'xml' ? parseXmlRecord(text) : flattenJson(parseJson(text));
      } catch {
        this.unparsable++;
        return null;
      }
    }
    const values = parseRecord(text, this.spec.delimiter);
    const columns = this.columns ?? [];
    const fields: Record<string, string> = {};
    values.forEach((value, index) => {
      fields[columns[index] ?? columnName(index)] = value;
    });
    return fields;
  }
}
