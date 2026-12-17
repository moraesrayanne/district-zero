import { describe, expect, it } from 'vitest';

import { stopReasonOf } from './stop-reason';

const OFF_SINCE = '2026-12-08T19:41:00.000Z';
const at = (minutes: number) => new Date(Date.parse(OFF_SINCE) + minutes * 60_000).toISOString();

describe('stopReasonOf', () => {
  it('is idle when the last stop by inactivity is within 2 minutes of the server being off', () => {
    expect(stopReasonOf(OFF_SINCE, at(-1))).toBe('idle');
    expect(stopReasonOf(OFF_SINCE, at(-2))).toBe('idle');
    expect(stopReasonOf(OFF_SINCE, at(1))).toBe('idle');
  });

  it('is manual when the stop by inactivity is another one', () => {
    expect(stopReasonOf(OFF_SINCE, at(-3))).toBe('manual');
    expect(stopReasonOf(OFF_SINCE, at(-600))).toBe('manual');
  });

  it('is manual when there was never a stop by inactivity', () => {
    expect(stopReasonOf(OFF_SINCE, null)).toBe('manual');
  });

  it('is empty when no stop is in view', () => {
    expect(stopReasonOf(null, at(0))).toBeNull();
    expect(stopReasonOf(null, null)).toBeNull();
  });
});
