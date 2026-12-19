import { describe, expect, it } from 'vitest';
import { BACKUP_TOLERANCE_MS } from './constants';
import { isInBackupWindow, todayWindowStart } from './brasilia-time';

const LEAD_MS = 15 * 60 * 1000;
const span = { lead: LEAD_MS, tolerance: BACKUP_TOLERANCE_MS };
const inWindow = (iso: string) => isInBackupWindow(new Date(iso), span);

// Brasilia is UTC-3: 03:00 there is 06:00Z. The window runs from 02:45 to 05:00 (exclusive).
describe('isInBackupWindow', () => {
  it.each([
    ['02:44', '2026-12-16T05:44:00Z', false],
    ['02:45', '2026-12-16T05:45:00Z', true],
    ['03:00', '2026-12-16T06:00:00Z', true],
    ['04:59', '2026-12-16T07:59:00Z', true],
    ['05:00', '2026-12-16T08:00:00Z', false],
  ])('at %s in Brasilia: %s -> %s', (_label, iso, expected) => {
    expect(inWindow(iso)).toBe(expected);
  });

  it('answers the same for the same instant written in another zone', () => {
    expect(inWindow('2026-12-16T02:45:00-03:00')).toBe(true);
    expect(inWindow('2026-12-16T05:45:00+00:00')).toBe(true);
    expect(inWindow('2026-12-15T21:45:00-08:00')).toBe(true);
    expect(inWindow('2026-12-16T02:44:00-03:00')).toBe(false);
    expect(inWindow('2026-12-16T05:00:00+00:00')).toBe(false);
  });

  it('uses the date of Brasilia, not the one of UTC', () => {
    // 23:59 in Brasilia on the 16th is already the 17th in UTC; the next window has not started.
    expect(inWindow('2026-12-17T02:59:00Z')).toBe(false);
    // 02:45 in Brasilia on the 17th is the start of that day's window.
    expect(inWindow('2026-12-17T05:45:00Z')).toBe(true);
    // 00:30 in Brasilia is before the window of the same day.
    expect(inWindow('2026-12-17T03:30:00Z')).toBe(false);
  });

  it('is closed all day outside the window', () => {
    expect(inWindow('2026-12-16T09:00:00Z')).toBe(false);
    expect(inWindow('2026-12-16T15:00:00Z')).toBe(false);
  });

  it('follows the lead and the tolerance it is given', () => {
    const now = new Date('2026-12-16T05:30:00Z');
    expect(isInBackupWindow(now, { lead: 0, tolerance: BACKUP_TOLERANCE_MS })).toBe(false);
    expect(isInBackupWindow(now, { lead: 30 * 60 * 1000, tolerance: 0 })).toBe(true);
    expect(
      isInBackupWindow(new Date('2026-12-16T06:00:00Z'), { lead: LEAD_MS, tolerance: 0 }),
    ).toBe(false);
  });

  it('throws on an invalid date', () => {
    expect(() => isInBackupWindow(new Date('nope'), span)).toThrow(RangeError);
  });
});

describe('todayWindowStart', () => {
  it('is 03:00 of the date of Brasilia, not of UTC', () => {
    expect(todayWindowStart(new Date('2026-12-16T15:00:00Z')).toISOString()).toBe(
      '2026-12-16T06:00:00.000Z',
    );
    expect(todayWindowStart(new Date('2026-12-17T02:30:00Z')).toISOString()).toBe(
      '2026-12-16T06:00:00.000Z',
    );
  });

  it('throws on an invalid date', () => {
    expect(() => todayWindowStart(new Date('nope'))).toThrow(RangeError);
  });
});
