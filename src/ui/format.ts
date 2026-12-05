const number = new Intl.NumberFormat('en');
const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
// gigabytes with two digits: limits like 1.25 GB must not read as 1.3 GB
const decimalGb = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });

export function formatNumber(value: number): string {
  return number.format(value);
}

const UNITS = ['KB', 'MB', 'GB', 'TB'] as const;

/**
 * Decimal units (1 KB = 1,000 B): whole bytes, one decimal for KB / MB, two for GB / TB. The value is rounded before the
 * unit is chosen, so 999,999 B reads "1 MB", never "1,000 KB".
 */
export function formatBytes(bytes: number): string {
  if (Math.round(bytes) < 1000) {
    return `${number.format(Math.round(bytes))} B`;
  }
  let value = bytes / 1000;
  for (let unit = 0; ; unit++) {
    const last = unit === UNITS.length - 1;
    const scale = unit >= 2 ? 100 : 10;
    const rounded = Math.round(value * scale) / scale;
    if (rounded < 1000 || last) {
      return `${(unit >= 2 ? decimalGb : decimal).format(rounded)} ${UNITS[unit]}`;
    }
    value /= 1000;
  }
}

/** A duration for people: "45 s", "4 min", "1 h 20 min". */
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds} s`;
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}
