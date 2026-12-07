import { describe, expect, it } from 'vitest';

import { formatBytes, formatNumber, formatPercent, formatRate } from './number';

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;

describe('formatNumber', () => {
  it('uses comma decimals and dot thousands', () => {
    expect(formatNumber(1234.5)).toBe('1.234,5');
    expect(formatNumber(1234567)).toBe('1.234.567');
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(-3.25, 2)).toBe('-3,25');
  });

  it('rounds to one decimal by default and accepts another limit', () => {
    expect(formatNumber(2.345)).toBe('2,3');
    expect(formatNumber(2.345, 2)).toBe('2,35');
    expect(formatNumber(2.7, 0)).toBe('3');
  });

  it.each([null, undefined, Number.NaN, Number.POSITIVE_INFINITY])('shows a dash for %s', (v) => {
    expect(formatNumber(v)).toBe('—');
  });
});

describe('formatPercent', () => {
  it('formats a 0 to 100 value with a comma and a glued sign', () => {
    expect(formatPercent(45.2)).toBe('45,2%');
    expect(formatPercent(45)).toBe('45%');
    expect(formatPercent(100)).toBe('100%');
    expect(formatPercent(12.345, 2)).toBe('12,35%');
  });

  it('shows a dash for missing values', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(Number.NaN)).toBe('—');
  });
});

describe('formatBytes', () => {
  it('stays in bytes below 1024', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('moves to KB at exactly 1024', () => {
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('1,5 KB');
  });

  it('uses base 1024 with the design units', () => {
    expect(formatBytes(512 * MB)).toBe('512 MB');
    expect(formatBytes(1.5 * GB)).toBe('1,5 GB');
    expect(formatBytes(3 * 1024 * GB)).toBe('3 TB');
  });

  it('promotes the unit when rounding would reach 1024', () => {
    expect(formatBytes(MB - 1)).toBe('1 MB');
  });

  it('stays in TB for huge values', () => {
    expect(formatBytes(2048 * 1024 * GB)).toBe('2048 TB');
  });

  it.each([null, undefined, Number.NaN, -1])('shows a dash for %s', (value) => {
    expect(formatBytes(value)).toBe('—');
  });
});

describe('formatRate', () => {
  it('appends /s to the byte format', () => {
    expect(formatRate(1.2 * MB)).toBe('1,2 MB/s');
    expect(formatRate(0)).toBe('0 B/s');
  });

  it('shows a dash for missing values', () => {
    expect(formatRate(null)).toBe('—');
  });
});
