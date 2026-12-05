import { detectTimestampFormat, parseTimestamp, type TimestampFormat } from './timestamp.ts';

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

/** How files are put in order: by path (natural order), by modification date, or by the timestamp of their first record. */
export type FileOrder = 'name' | 'modified' | 'first-record';

/** A scanned file, as the history needs it. */
export interface HistoryFile {
  path: string;
  /** modification date (ms) */
  modified: number;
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
  /** snapshots: the order of the files; log: the order of records without a usable timestamp */
  fileOrder: FileOrder;
  timestampField: string | null;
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
  fileOrder: 'name',
  timestampField: null,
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

/** The rank of each file in the chosen order. */
function fileRanks(files: readonly HistoryFile[], order: FileOrder, format: TimestampFormat | null): number[] {
  const indexes = files.map((_, index) => index);
  if (order === 'modified') {
    indexes.sort((a, b) => (files[a]?.modified ?? 0) - (files[b]?.modified ?? 0) || a - b);
  } else if (order === 'first-record' && format !== null) {
    const time = (file: HistoryFile | undefined) =>
      file?.firstTimestamp ? (parseTimestamp(file.firstTimestamp, format) ?? Infinity) : Infinity;
    indexes.sort((a, b) => time(files[a]) - time(files[b]) || a - b);
  }
  const ranks = new Array<number>(files.length);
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
  hits: readonly HistoryHit[],
  options: HistoryOptions,
): History {
  const timestampField = options.timestampField;
  const samples =
    timestampField === null
      ? []
      : [...hits.map((hit) => hit.fields[timestampField] ?? ''), ...files.map((file) => file.firstTimestamp ?? '')];
  const format = timestampField === null ? null : (options.timestampFormat ?? detectTimestampFormat(samples));
  const parse = (text: string | null | undefined) =>
    text === null || text === undefined || format === null ? null : parseTimestamp(text, format);
  const ranks = fileRanks(files, options.fileOrder, format);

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
    const order = files.map((_, index) => index).sort((a, b) => (ranks[a] ?? 0) - (ranks[b] ?? 0));
    for (const file of order) {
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
    // by time; records without one after the others; then file order and line
    observations.sort(
      (a, b) =>
        (a.time ?? Infinity) - (b.time ?? Infinity) ||
        (ranks[a.file] ?? 0) - (ranks[b.file] ?? 0) ||
        (a.line ?? 0) - (b.line ?? 0),
    );
  }
  const untimed =
    timestampField === null
      ? 0
      : observations.filter((observation) => observation.fields && observation.time === null).length;

  const ignored = new Set(options.ignoredFields);
  if (timestampField !== null) {
    ignored.add(timestampField);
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
