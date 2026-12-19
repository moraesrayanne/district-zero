import { describe, expect, it } from 'vitest';

import { dayLabel, groupByDay } from './days';

// Wednesday, 9 December 2026, 15:00 in Brasília.
const NOW = new Date('2026-12-09T18:00:00.000Z');

describe('dayLabel', () => {
  it('says today and yesterday with the day', () => {
    expect(dayLabel('2026-12-09T12:00:00.000Z', NOW)).toBe('Hoje · quarta, 09 dez');
    expect(dayLabel('2026-12-08T12:00:00.000Z', NOW)).toBe('Ontem · terça, 08 dez');
  });

  it('says the weekday and the date for older days, with the year when it is not this one', () => {
    expect(dayLabel('2026-12-05T12:00:00.000Z', NOW)).toBe('sábado, 05 dez');
    expect(dayLabel('2025-12-05T12:00:00.000Z', NOW)).toBe('sexta, 05 dez 2025');
  });

  it('uses the calendar of São Paulo: 01:30 UTC is still the day before there', () => {
    expect(dayLabel('2026-12-10T01:30:00.000Z', NOW)).toBe('Hoje · quarta, 09 dez');
  });
});

describe('groupByDay', () => {
  it('groups by the day of São Paulo, not of UTC, keeping the order', () => {
    const items = [
      { id: 1, at: '2026-12-06T03:30:00.000Z' },
      { id: 2, at: '2026-12-06T01:30:00.000Z' },
      { id: 3, at: '2026-12-05T23:00:00.000Z' },
      { id: 4, at: '2026-12-04T12:00:00.000Z' },
    ];

    const days = groupByDay(items, NOW);

    expect(days.map((day) => [day.label, day.items.map((item) => item.id)])).toEqual([
      ['domingo, 06 dez', [1]],
      ['sábado, 05 dez', [2, 3]],
      ['sexta, 04 dez', [4]],
    ]);
  });

  it('is empty when there is nothing', () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });
});
