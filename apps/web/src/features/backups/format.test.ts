import { describe, expect, it } from 'vitest';

import { formatRunDate, isToday } from './format';

// 03:00 in Brasilia is 06:00 UTC (no daylight saving time since 2019).
describe('formatRunDate', () => {
  const NOW = '2026-12-10T15:00:00.000Z';

  it.each([
    ['2026-12-10T06:00:01.000Z', 'Hoje, 03:00'],
    ['2026-12-09T06:00:01.000Z', 'Ontem, 03:00'],
    ['2026-12-03T06:00:01.000Z', '03 dez, 03:00'],
    ['2026-11-29T06:04:00.000Z', '29 nov, 03:04'],
  ])('%s is %s', (startedAt, text) => {
    expect(formatRunDate(startedAt, NOW)).toBe(text);
  });

  it('turns the day at midnight of Brasilia, not at midnight UTC', () => {
    // 01:30 UTC of the 11th is still 22:30 of the 10th in Brasilia.
    expect(formatRunDate('2026-12-10T21:00:00.000Z', '2026-12-11T01:30:00.000Z')).toBe(
      'Hoje, 18:00',
    );
    // 03:30 UTC of the 11th is 00:30 of the 11th in Brasilia: yesterday is the 10th.
    expect(formatRunDate('2026-12-10T21:00:00.000Z', '2026-12-11T03:30:00.000Z')).toBe(
      'Ontem, 18:00',
    );
  });

  it('turns the month and the year', () => {
    expect(formatRunDate('2026-12-31T06:00:00.000Z', '2027-01-01T15:00:00.000Z')).toBe(
      'Ontem, 03:00',
    );
    expect(formatRunDate('2026-12-30T06:00:00.000Z', '2027-01-01T15:00:00.000Z')).toBe(
      '30 dez, 03:00',
    );
  });

  it('knows today', () => {
    expect(isToday('2026-12-10T06:00:00.000Z', NOW)).toBe(true);
    expect(isToday('2026-12-09T06:00:00.000Z', NOW)).toBe(false);
  });
});
