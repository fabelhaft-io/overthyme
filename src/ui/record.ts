import { LIMITS } from '../core/limits.ts';

/** What the user asks for: which record (key column and values) and which column says when. */
export interface RecordSettings {
  keyField: string;
  /** one key value per line */
  valuesText: string;
  timestampField: string | null;
}

/** The key values of the form: one per line, trimmed, distinct, not empty, at most `LIMITS.values`. */
export function parseValues(text: string): string[] {
  return [...new Set(text.split('\n').map((value) => value.trim()))]
    .filter((value) => value !== '')
    .slice(0, LIMITS.values);
}
