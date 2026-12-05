import type { History, HistoryMode, Observation, Version } from '../../core/history/history.ts';
import { dateInName } from '../../core/history/timestamp.ts';
import { formatNumber } from '../format.ts';

/** The file name of a path. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * When an observation is, for people: its timestamp as written (change log, or snapshots with one); else, for
 * snapshots, the date in the file name, or the file name.
 */
export function timeLabel(observation: Observation, mode: HistoryMode, paths: readonly string[]): string {
  const path = paths[observation.file] ?? '';
  if (observation.timestamp !== null && observation.timestamp.trim() !== '') {
    return observation.timestamp;
  }
  if (mode === 'snapshots' || observation.line === null) {
    return dateInName(baseName(path)) ?? baseName(path);
  }
  return `${baseName(path)}, line ${formatNumber(observation.line)}`;
}

/** Where an observation comes from: "2026-01-02.csv, line 4,712". */
export function sourceLabel(observation: Observation, paths: readonly string[]): string {
  const path = paths[observation.file] ?? '';
  return observation.line === null ? path : `${path}, line ${formatNumber(observation.line)}`;
}

/** How long a version lasted: "2026-01-02 - 2026-03-13 · 71 files" (snapshots) or "3 records" (change log). */
export function spanLabel(
  history: History,
  from: number,
  to: number,
  mode: HistoryMode,
  paths: readonly string[],
): string {
  const first = history.observations[from];
  const last = history.observations[to];
  if (!first || !last) {
    return '';
  }
  const start = timeLabel(first, mode, paths);
  const count = to - from + 1;
  if (count === 1) {
    return start;
  }
  const unit = mode === 'snapshots' ? 'files' : 'records';
  return `${start} – ${timeLabel(last, mode, paths)} · ${formatNumber(count)} ${unit}`;
}

export const KIND_WORDS: Record<Version['kind'], string> = {
  first: 'first seen',
  changed: 'changed',
  removed: 'gone',
  back: 'back again',
  absent: 'not there yet',
};

/** A value as shown: empty values are visible. */
export function show(value: string | null): string {
  return value === null ? '∅' : value === '' ? '""' : value;
}

export type Order = 'oldest' | 'newest';

/** Indexes 0..count-1 in display order. */
export function displayOrder(count: number, order: Order): number[] {
  const indexes = Array.from({ length: count }, (_, index) => index);
  return order === 'newest' ? indexes.reverse() : indexes;
}
