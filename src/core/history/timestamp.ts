/**
 * Timestamps as they appear in exports, parsed to milliseconds for ordering (CLAUDE.md, "History"). Times without
 * a zone are read as UTC: what matters is the order, and every value of one column is read the same way. The text
 * as written is what the views show.
 */

export type TimestampFormat = 'iso' | 'german' | 'us' | 'unix-s' | 'unix-ms';

export const TIMESTAMP_FORMATS: Record<TimestampFormat, string> = {
  iso: 'ISO 8601 (2026-03-14 or 2026-03-14T08:30:00Z)',
  german: 'day.month.year (14.03.2026 08:30)',
  us: 'month/day/year (03/14/2026 8:30 AM)',
  'unix-s': 'Unix time in seconds',
  'unix-ms': 'Unix time in milliseconds',
};

// the zone: Z, +01:00, +0100 - or +01, as PostgreSQL writes timestamptz when the minutes are 0
const ISO =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const COMPACT = /^(\d{4})(\d{2})(\d{2})(?:[T ]?(\d{2})(\d{2})(\d{2})?)?$/;
const DAY_FIRST = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const MONTH_FIRST = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i;

/** UTC milliseconds of a date and time, or null if a part is out of range (31 February). */
function utc(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, ms = 0): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) {
    return null;
  }
  const time = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  return new Date(time).getUTCDate() === day ? time : null;
}

const number = (text: string | undefined) => (text === undefined ? 0 : Number(text));

/** Parses `text` in `format`; null if it doesn't fit. */
export function parseTimestamp(text: string, format: TimestampFormat): number | null {
  const value = text.trim();
  switch (format) {
    case 'iso': {
      const match = ISO.exec(value) ?? COMPACT.exec(value);
      if (!match) {
        return null;
      }
      const [, y, mo, d, h, mi, s, fraction, zone] = match;
      // truncated, not rounded: 23:59:59.9999999 (an open period's end) stays on its day
      const ms = fraction === undefined ? 0 : Number(fraction.slice(0, 3).padEnd(3, '0'));
      const time = utc(number(y), number(mo), number(d), number(h), number(mi), number(s), ms);
      if (time === null || zone === undefined || zone.toUpperCase() === 'Z') {
        return time;
      }
      const sign = zone.startsWith('-') ? -1 : 1;
      const digits = zone.replace(/[^\d]/g, '');
      return time - sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) * 60_000;
    }
    case 'german': {
      const match = DAY_FIRST.exec(value);
      return match
        ? utc(
            number(match[3]),
            number(match[2]),
            number(match[1]),
            number(match[4]),
            number(match[5]),
            number(match[6]),
          )
        : null;
    }
    case 'us': {
      const match = MONTH_FIRST.exec(value);
      if (!match) {
        return null;
      }
      let hour = number(match[4]);
      const half = match[7]?.toUpperCase();
      if (half !== undefined && (hour < 1 || hour > 12)) {
        return null;
      }
      if (half === 'PM' && hour < 12) {
        hour += 12;
      } else if (half === 'AM' && hour === 12) {
        hour = 0;
      }
      return utc(number(match[3]), number(match[1]), number(match[2]), hour, number(match[5]), number(match[6]));
    }
    case 'unix-s':
      return /^\d{9,11}(\.\d+)?$/.test(value) ? Math.round(Number(value) * 1000) : null;
    case 'unix-ms':
      return /^\d{12,14}$/.test(value) ? Number(value) : null;
  }
}

/**
 * What {@link parseTimestamp} cuts off an ISO timestamp: the digits of its fraction below the millisecond, as
 * nanoseconds (`.1234567` -> 456 700) - to order times that are equal to the millisecond. 0 for other formats.
 */
export function subMillisecond(text: string, format: TimestampFormat): number {
  const fraction = format === 'iso' ? ISO.exec(text.trim())?.[7] : undefined;
  return fraction === undefined ? 0 : Number(fraction.padEnd(9, '0').slice(3));
}

/**
 * The format most of `samples` parse in (ties: the order of {@link TIMESTAMP_FORMATS}), or null if none parses at
 * least half of them. Day-first and month-first dates both parse `03/04/2026`: the one that parses more decides.
 */
export function detectTimestampFormat(samples: readonly string[]): TimestampFormat | null {
  const values = samples
    .map((sample) => sample.trim())
    .filter((sample) => sample !== '')
    .slice(0, 1000);
  if (values.length === 0) {
    return null;
  }
  let best: TimestampFormat | null = null;
  let bestCount = 0;
  for (const format of Object.keys(TIMESTAMP_FORMATS) as TimestampFormat[]) {
    const count = values.filter((value) => parseTimestamp(value, format) !== null).length;
    if (count > bestCount) {
      best = format;
      bestCount = count;
    }
  }
  return bestCount * 2 >= values.length ? best : null;
}

/** A date in a file name (`export_2026-03-14.csv`, `20260314.csv`, `14.03.2026.csv`) as ISO date text, or null. */
export function dateInName(name: string): string | null {
  const iso = /(?:^|\D)(\d{4})-?(\d{2})-?(\d{2})(?:\D|$)/.exec(name);
  if (iso && utc(Number(iso[1]), Number(iso[2]), Number(iso[3])) !== null) {
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  const german = /(?:^|\D)(\d{2})\.(\d{2})\.(\d{4})(?:\D|$)/.exec(name);
  if (german && utc(Number(german[3]), Number(german[2]), Number(german[1])) !== null) {
    return `${german[3]}-${german[2]}-${german[1]}`;
  }
  return null;
}
