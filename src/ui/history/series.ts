import type { History } from '../../core/history/history.ts';

/**
 * One field over time, for the field history view: runs of consecutive observations with the same value (null:
 * the record was absent, or didn't have the field), and whether all values are numbers (then they are drawn as a
 * step chart).
 */

export interface Run {
  /** index of the first and last observation */
  from: number;
  to: number;
  value: string | null;
  /** the value as a number, or null */
  number: number | null;
}

export interface Series {
  field: string;
  runs: Run[];
  /** every value present is a number (and there is at least one) */
  numeric: boolean;
  /** smallest and largest number */
  min: number;
  max: number;
}

/** `12.50`, `-3`, `1,5` (decimal comma), `1e3`; not `12 €`, `1.234,50` or an empty value. */
export function parseNumber(text: string): number | null {
  const value = text.trim();
  if (!/^[+-]?(\d+([.,]\d+)?|\.\d+)(e[+-]?\d+)?$/i.test(value)) {
    return null;
  }
  const number = Number(value.replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

export function fieldSeries(history: History, field: string, trim: boolean): Series {
  const runs: Run[] = [];
  let numeric = true;
  let present = 0;
  let min = Infinity;
  let max = -Infinity;
  history.observations.forEach((observation, index) => {
    const raw = observation.fields?.[field];
    const value = raw === undefined ? null : trim ? raw.trim() : raw;
    const last = runs.at(-1);
    if (last && last.value === value) {
      last.to = index;
      return;
    }
    const number = value === null ? null : parseNumber(value);
    if (value !== null) {
      present++;
      if (number === null) {
        numeric = false;
      } else {
        min = Math.min(min, number);
        max = Math.max(max, number);
      }
    }
    runs.push({ from: index, to: index, value, number });
  });
  return { field, runs, numeric: numeric && present > 0, min, max };
}

/**
 * The field to show first: the one that changes most often (numbers first), not the key or the timestamp; else
 * the first other field.
 */
export function defaultField(history: History, hidden: readonly string[]): string | null {
  const changes = new Map<string, number>();
  for (const version of history.versions) {
    for (const change of version.changes) {
      changes.set(change.field, (changes.get(change.field) ?? 0) + 1);
    }
  }
  const candidates = history.fields.filter((field) => !hidden.includes(field));
  const numeric = (field: string) =>
    history.observations.some((observation) => {
      const value = observation.fields?.[field];
      return value !== undefined && parseNumber(value) !== null;
    });
  const ranked = [...candidates].sort(
    (a, b) =>
      (changes.get(b) ?? 0) - (changes.get(a) ?? 0) ||
      Number(numeric(b)) - Number(numeric(a)) ||
      candidates.indexOf(a) - candidates.indexOf(b),
  );
  return ranked[0] ?? null;
}

/**
 * Axis ticks for `min`..`max`: about `count` steps of 1, 2 or 5 times a power of ten, starting and ending on a
 * step (0 - 20 - 40 - 60, not -4.8 - 18.4 - 41.6 - 64.8). Equal values get a step around them.
 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  let low = min;
  let high = max;
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1;
    low -= pad;
    high += pad;
  }
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((factor) => factor * power >= rough) ?? 10) * power;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  // multiplied, not added up: no 0.30000000000000004
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(12)));
}
