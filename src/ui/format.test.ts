import { describe, expect, it } from 'vitest';
import { formatBytes, formatDuration, formatNumber } from './format.ts';

describe('format', () => {
  it('formats byte sizes in decimal units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1000)).toBe('1 KB');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1500)).toBe('1.5 KB');
    expect(formatBytes(50_000_000)).toBe('50 MB');
    expect(formatBytes(50 * 1024 * 1024)).toBe('52.4 MB');
    expect(formatBytes(3_000_000_000)).toBe('3 GB');
    expect(formatBytes(1_250_000_000)).toBe('1.25 GB');
    expect(formatBytes(1_500_000_000_000)).toBe('1.5 TB');
    expect(formatBytes(365_000_000_000)).toBe('365 GB');
  });

  it('rounds before it picks the unit', () => {
    expect(formatBytes(999_949)).toBe('999.9 KB');
    expect(formatBytes(999_950)).toBe('1 MB');
    expect(formatBytes(999_999)).toBe('1 MB');
    expect(formatBytes(999_960_000)).toBe('1 GB');
    expect(formatBytes(999.6)).toBe('1 KB');
  });

  it('formats durations', () => {
    expect(formatDuration(44_600)).toBe('45 s');
    expect(formatDuration(4 * 60_000 + 10_000)).toBe('4 min');
    expect(formatDuration(80 * 60_000)).toBe('1 h 20 min');
    expect(formatDuration(120 * 60_000)).toBe('2 h');
  });

  it('formats numbers with separators', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
  });
});
