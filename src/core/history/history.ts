import { expandJsonColumns } from '../formats/jsonl.ts';
import { detectTimestampFormat, parseTimestamp, subMillisecond, type TimestampFormat } from './timestamp.ts';

/**
 * The history of one record (CLAUDE.md, "History"): the records found for one key value, put in order and merged
 * into versions - consecutive records with the same fields - with the field changes from one version to the next.
 * Plain functions on the hits, which are few (bounded by the hit budget): it runs on the page and again whenever
 * an option changes.
 */

/**
 * `snapshots`: every file is the whole data set at one moment, so a file without the record means it was absent
 * then; `log`: a file holds changes, so a record that isn't there says nothing.
 */
export type HistoryMode = 'snapshots' | 'log';

/** A scanned file, as the history needs it. */
export interface HistoryFile {
  path: string;
  /** the timestamp field of its first record, if there was one */
  firstTimestamp: string | null;
  /** false: the scan of this file failed - it says nothing about the record */
  scanned: boolean;
}

/** A record found: in which file, where, and its fields. */
export interface HistoryHit {
  file: number;
  line: number;
  fields: Record<string, string>;
}

export interface HistoryOptions {
  mode: HistoryMode;
  /**
   * snapshots: the order of the files; log: the order of records without a usable timestamp - file indexes, as the
   * user sorted or arranged the list of files (files missing from it follow, in index order)
   */
  fileOrder: readonly number[];
  timestampField: string | null;
  /**
   * change log: the end of each record's validity (a temporal table's `ValidTo` / `SysEndTime`), in the format of
   * the timestamp field. A record that ends before the next one starts - or before 9999, the open end - was
   * deleted then. Like the timestamp field, it never makes a new version. Only in a change log (see
   * {@link periodEnd}): in snapshots a column named like it (an offer's end date) is data like any other.
   */
  periodEndField: string | null;
  /** columns holding JSON objects / arrays are compared field by field (`Data.price`), not as one text */
  expandJson: boolean;
  /** null: detected from the values */
  timestampFormat: TimestampFormat | null;
  /** fields whose changes don't make a new version (the timestamp field never does) */
  ignoredFields: readonly string[];
  /** compare values without leading and trailing spaces */
  trim: boolean;
  ignoreCase: boolean;
}

export const DEFAULT_HISTORY_OPTIONS: HistoryOptions = {
  mode: 'snapshots',
  fileOrder: [],
  timestampField: null,
  periodEndField: null,
  expandJson: true,
  timestampFormat: null,
  ignoredFields: [],
  trim: true,
  ignoreCase: false,
};

/** One point in time: the record as found there, or its absence (snapshots only). */
export interface Observation {
  file: number;
  /** null for an absence */
  line: number | null;
  fields: Record<string, string> | null;
  /** the timestamp as written (the record's, or for snapshots ordered by first record the file's), or null */
  timestamp: string | null;
  /** parsed `timestamp` (ms), null if missing or unparsable */
  time: number | null;
}

export interface FieldChange {
  field: string;
  kind: 'changed' | 'added' | 'removed';
  old: string | null;
  new: string | null;
}

/**
 * A run of observations with the same state. `kind`: `first` - the first version the record has; `changed` - its
 * fields changed; `removed` - absent from here on (snapshots); `back` - present again after an absence (its changes
 * are against the last version before it); `absent` - not yet present in the first files (snapshots).
 */
export interface Version {
  kind: 'first' | 'changed' | 'removed' | 'back' | 'absent';
  /** index of its first and last observation */
  from: number;
  to: number;
  /** the record's fields (of its first observation), null while absent */
  fields: Record<string, string> | null;
  changes: FieldChange[];
}

export interface History {
  observations: Observation[];
  versions: Version[];
  /** every field of the record, in the order they first appear */
  fields: string[];
  /** the timestamp format used, null if there is no timestamp field or none fits */
  timestampFormat: TimestampFormat | null;
  /** records whose timestamp is missing or doesn't parse (placed after the others, in file order) */
  untimed: number;
  /** snapshots: files that hold the record more than once (each record is an observation) */
  duplicateFiles: number;
}

/** The file indexes in `order`: valid ones once, in that order, then the files missing from it. */
function orderFiles(count: number, order: readonly number[]): number[] {
  const placed = new Set<number>();
  for (const index of order) {
    if (Number.isInteger(index) && index >= 0 && index < count) {
      placed.add(index);
    }
  }
  return [...placed, ...Array.from({ length: count }, (_, index) => index).filter((index) => !placed.has(index))];
}

/** The rank of each file in an order. */
function fileRanks(indexes: readonly number[]): number[] {
  const ranks = new Array<number>(indexes.length);
  indexes.forEach((file, rank) => {
    ranks[file] = rank;
  });
  return ranks;
}

/** The fields that count for "same version": ignored ones and the timestamp left out, values normalized. */
function stateKey(
  fields: Record<string, string> | null,
  ignored: ReadonlySet<string>,
  options: HistoryOptions,
): string {
  if (fields === null) {
    return '\u0000absent';
  }
  const parts: string[] = [];
  for (const field of Object.keys(fields).sort()) {
    if (!ignored.has(field)) {
      parts.push(field, normalize(fields[field] ?? '', options));
    }
  }
  return JSON.stringify(parts);
}

function normalize(value: string, options: HistoryOptions): string {
  const trimmed = options.trim ? value.trim() : value;
  return options.ignoreCase ? trimmed.toLowerCase() : trimmed;
}

/** The changes from `before` to `after`, in field order; ignored fields don't count. */
export function fieldChanges(
  before: Record<string, string>,
  after: Record<string, string>,
  fields: readonly string[],
  ignored: ReadonlySet<string>,
  options: HistoryOptions,
): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of fields) {
    if (ignored.has(field)) {
      continue;
    }
    const old = before[field];
    const value = after[field];
    if (old === undefined && value !== undefined) {
      changes.push({ field, kind: 'added', old: null, new: value });
    } else if (old !== undefined && value === undefined) {
      changes.push({ field, kind: 'removed', old, new: null });
    } else if (old !== undefined && value !== undefined && normalize(old, options) !== normalize(value, options)) {
      changes.push({ field, kind: 'changed', old, new: value });
    }
  }
  return changes;
}

/** The history of the records found for one key value. */
export function buildHistory(
  files: readonly HistoryFile[],
  found: readonly HistoryHit[],
  options: HistoryOptions,
): History {
  const hits = options.expandJson ? found.map((hit) => ({ ...hit, fields: expandJsonColumns(hit.fields) })) : found;
  const timestampField = options.timestampField;
  const samples =
    timestampField === null
      ? []
      : [...hits.map((hit) => hit.fields[timestampField] ?? ''), ...files.map((file) => file.firstTimestamp ?? '')];
  const format = timestampField === null ? null : (options.timestampFormat ?? detectTimestampFormat(samples));
  const parse = (text: string | null | undefined) =>
    text === null || text === undefined || format === null ? null : parseTimestamp(text, format);
  const fileOrder = orderFiles(files.length, options.fileOrder);
  const ranks = fileRanks(fileOrder);
  const end = periodEnd(options);

  const fields: string[] = [];
  const seenFields = new Set<string>();
  for (const hit of [...hits].sort((a, b) => (ranks[a.file] ?? 0) - (ranks[b.file] ?? 0) || a.line - b.line)) {
    for (const field of Object.keys(hit.fields)) {
      if (!seenFields.has(field)) {
        seenFields.add(field);
        fields.push(field);
      }
    }
  }

  const observations: Observation[] = [];
  let duplicateFiles = 0;
  if (options.mode === 'snapshots') {
    // one moment per file, in file order; a file that failed says nothing
    const byFile = new Map<number, HistoryHit[]>();
    for (const hit of hits) {
      const list = byFile.get(hit.file) ?? [];
      list.push(hit);
      byFile.set(hit.file, list);
    }
    for (const file of fileOrder) {
      const found = (byFile.get(file) ?? []).sort((a, b) => a.line - b.line);
      if (found.length > 1) {
        duplicateFiles++;
      }
      if (found.length === 0) {
        if (files[file]?.scanned) {
          const timestamp = files[file]?.firstTimestamp ?? null;
          observations.push({ file, line: null, fields: null, timestamp, time: parse(timestamp) });
        }
        continue;
      }
      for (const hit of found) {
        const timestamp = (timestampField !== null ? hit.fields[timestampField] : undefined) ?? null;
        observations.push({ file, line: hit.line, fields: hit.fields, timestamp, time: parse(timestamp) });
      }
    }
  } else {
    for (const hit of hits) {
      const timestamp = (timestampField !== null ? hit.fields[timestampField] : undefined) ?? null;
      observations.push({ file: hit.file, line: hit.line, fields: hit.fields, timestamp, time: parse(timestamp) });
    }
    // by time; records without one after the others. Times are milliseconds: equal ones by the rest of the fraction
    // (two updates of a temporal table can be microseconds apart), then by the period's end (rows of one
    // transaction: the history row's period is empty, the current row's isn't), then by file order and line
    const ties = new Map<Observation, [number, number, number]>();
    for (const observation of observations) {
      const endText = end === null ? undefined : observation.fields?.[end];
      ties.set(observation, [
        observation.timestamp === null || format === null ? 0 : subMillisecond(observation.timestamp, format),
        parse(endText) ?? Infinity,
        endText === undefined || format === null ? 0 : subMillisecond(endText, format),
      ]);
    }
    const tie = (a: Observation, b: Observation) => {
      const [fineA, endA, endFineA] = ties.get(a) ?? [0, 0, 0];
      const [fineB, endB, endFineB] = ties.get(b) ?? [0, 0, 0];
      return fineA - fineB || (endA === endB ? endFineA - endFineB : endA < endB ? -1 : 1);
    };
    observations.sort(
      (a, b) =>
        (a.time ?? Infinity) - (b.time ?? Infinity) ||
        tie(a, b) ||
        (ranks[a.file] ?? 0) - (ranks[b.file] ?? 0) ||
        (a.line ?? 0) - (b.line ?? 0),
    );
    if (end !== null) {
      observations.splice(0, observations.length, ...withDeletions(observations, end, parse));
    }
  }
  const untimed =
    timestampField === null
      ? 0
      : observations.filter((observation) => observation.fields && observation.time === null).length;

  const ignored = new Set(options.ignoredFields);
  if (timestampField !== null) {
    ignored.add(timestampField);
  }
  if (end !== null) {
    ignored.add(end);
  }
  const versions: Version[] = [];
  let currentKey: string | null = null;
  let lastPresent: Record<string, string> | null = null;
  observations.forEach((observation, index) => {
    const key = stateKey(observation.fields, ignored, options);
    const current = versions.at(-1);
    if (current && key === currentKey) {
      current.to = index;
      return;
    }
    currentKey = key;
    const fieldsHere = observation.fields;
    let kind: Version['kind'];
    let changes: FieldChange[] = [];
    if (fieldsHere === null) {
      kind = lastPresent === null ? 'absent' : 'removed';
    } else if (lastPresent === null) {
      kind = 'first';
    } else {
      kind = current?.fields === null ? 'back' : 'changed';
      changes = fieldChanges(lastPresent, fieldsHere, fields, ignored, options);
    }
    versions.push({ kind, from: index, to: index, fields: fieldsHere, changes });
    if (fieldsHere !== null) {
      lastPresent = fieldsHere;
    }
  });

  return { observations, versions, fields, timestampFormat: format, untimed, duplicateFiles };
}

/** From 9999-01-01 on, a period's end means "still valid" (SQL Server writes 9999-12-31 23:59:59.9999999). */
const OPEN_END = Date.UTC(9999, 0, 1);

/**
 * The observations of a change log (in time order) with an absence after each record whose period ends before the
 * next one starts (deleted, maybe inserted again later) - or ends at all, for the last one. An empty or open end,
 * or one that doesn't parse, says the record was still valid.
 */
function withDeletions(
  observations: readonly Observation[],
  periodEndField: string,
  parse: (text: string | null | undefined) => number | null,
): Observation[] {
  const result: Observation[] = [];
  observations.forEach((observation, index) => {
    result.push(observation);
    const text = observation.fields?.[periodEndField];
    const end = parse(text);
    if (observation.time === null || end === null || end >= OPEN_END) {
      return;
    }
    const next = observations[index + 1];
    if (next === undefined || next.time === null || next.time > end) {
      result.push({ file: observation.file, line: null, fields: null, timestamp: text ?? null, time: end });
    }
  });
  return result;
}

/** The period end field in effect: only a change log has one (snapshots compare every column). */
export function periodEnd(options: Pick<HistoryOptions, 'mode' | 'periodEndField'>): string | null {
  return options.mode === 'log' ? options.periodEndField : null;
}

/** A guess at the column holding the end of a record's validity (temporal tables), or null. */
export function guessPeriodEnd(fields: readonly string[]): string | null {
  return (
    fields.find((field) =>
      /^(valid_?to|valid_?until|valid_?till|sys_?end_?time|period_?end|end_?time|g(ue|ü)ltig_?bis)$/i.test(field),
    ) ?? null
  );
}

/** A guess at the mode: change log if any file holds the record more than once, else snapshots. */
export function guessMode(hits: readonly HistoryHit[]): HistoryMode {
  const files = new Set<number>();
  for (const hit of hits) {
    if (files.has(hit.file)) {
      return 'log';
    }
    files.add(hit.file);
  }
  return 'snapshots';
}
