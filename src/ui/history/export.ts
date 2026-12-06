import type { History, HistoryMode } from '../../core/history/history.ts';
import { sourceLabel, timeLabel } from './labels.ts';

/**
 * A history as a file: versions (one row per version, with its time range, its fields and what changed) or records
 * (one row per record found, in history order). CSV for spreadsheets (RFC 4180, CRLF, with a BOM so spreadsheet
 * programs read UTF-8), JSON with the full structure.
 */

export type ExportKind = 'versions' | 'records';
export type ExportFormat = 'csv' | 'json';

export interface ExportSource {
  history: History;
  mode: HistoryMode;
  paths: readonly string[];
  keyField: string;
  value: string;
}

interface Table {
  columns: string[];
  rows: string[][];
}

/** One row per version: number, kind, from, to, how many files / records, where it was first seen, fields, changes. */
export function versionsTable({ history, mode, paths }: ExportSource): Table {
  const columns = ['version', 'kind', 'from', 'to', mode === 'snapshots' ? 'files' : 'records', 'source'];
  const rows = history.versions.map((version, index) => {
    const first = history.observations[version.from];
    const last = history.observations[version.to];
    return [
      String(index + 1),
      version.kind,
      first ? timeLabel(first, mode, paths) : '',
      last ? timeLabel(last, mode, paths) : '',
      String(version.to - version.from + 1),
      first ? sourceLabel(first, paths) : '',
      ...history.fields.map((field) => version.fields?.[field] ?? ''),
      version.changes
        .map((change) => `${change.field}: ${change.old ?? '(none)'} -> ${change.new ?? '(none)'}`)
        .join('; '),
    ];
  });
  return { columns: [...columns, ...history.fields, 'changes'], rows };
}

/** One row per record found, in history order: file, line, fields. */
export function recordsTable({ history, paths }: ExportSource): Table {
  const rows = history.observations.flatMap((observation) =>
    observation.fields === null
      ? []
      : [
          [
            paths[observation.file] ?? '',
            String(observation.line ?? ''),
            ...history.fields.map((field) => observation.fields?.[field] ?? ''),
          ],
        ],
  );
  return { columns: ['file', 'line', ...history.fields], rows };
}

/** The versions with their full structure. */
export function versionsJson({ history, mode, paths, keyField, value }: ExportSource) {
  return {
    key: { field: keyField, value },
    mode,
    versions: history.versions.map((version, index) => {
      const first = history.observations[version.from];
      const last = history.observations[version.to];
      return {
        version: index + 1,
        kind: version.kind,
        from: first ? timeLabel(first, mode, paths) : null,
        to: last ? timeLabel(last, mode, paths) : null,
        observations: version.to - version.from + 1,
        file: first ? (paths[first.file] ?? null) : null,
        line: first?.line ?? null,
        fields: version.fields,
        changes: version.changes,
      };
    }),
  };
}

/** The records found, in history order. */
export function recordsJson({ history, mode, paths, keyField, value }: ExportSource) {
  return {
    key: { field: keyField, value },
    mode,
    records: history.observations.flatMap((observation) =>
      observation.fields === null
        ? []
        : [{ file: paths[observation.file] ?? null, line: observation.line, fields: observation.fields }],
    ),
  };
}

/**
 * A CSV field, quoted if it needs to be. A value a spreadsheet would run as a formula (`=HYPERLINK(...)`, `+1+2`,
 * `@SUM(...)` - exported data often comes from elsewhere) gets a `'` in front, so it stays text; numbers like
 * `-1.5` or `+3` stay as they are.
 */
function csvField(value: string): string {
  const formula = /^[=+\-@\t\r]/.test(value) && !/^[+-]?(\d+([.,]\d+)*|[.,]\d+)$/.test(value);
  const safe = formula ? `'${value}` : value;
  return /[",\r\n]/.test(safe) || safe !== safe.trim() ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(table: Table): string {
  return [table.columns, ...table.rows].map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

export function exportBlob(source: ExportSource, kind: ExportKind, format: ExportFormat): Blob {
  if (format === 'json') {
    const data = kind === 'versions' ? versionsJson(source) : recordsJson(source);
    return new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  }
  const table = kind === 'versions' ? versionsTable(source) : recordsTable(source);
  return new Blob(['﻿', toCsv(table)], { type: 'text/csv' });
}

/** `overthyme-4711-versions.csv`: the key value, made safe for file names. */
export function exportName(value: string, kind: ExportKind, format: ExportFormat): string {
  const safe = value
    .replace(/[^\p{L}\p{N}._-]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `overthyme-${safe || 'record'}-${kind}.${format}`;
}
