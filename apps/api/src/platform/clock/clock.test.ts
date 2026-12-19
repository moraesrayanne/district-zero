import { describe, expect, it } from 'vitest';
import { createFakeClock, createSystemClock } from '.';

describe('createSystemClock', () => {
  it('returns the current time', () => {
    const before = Date.now();

    const now = createSystemClock().now().getTime();

    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('createFakeClock', () => {
  it('stays still until it is moved', () => {
    const clock = createFakeClock(new Date('2026-03-01T00:00:00.000Z'));

    expect(clock.now().toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });

  it('advances and jumps on request', () => {
    const clock = createFakeClock(new Date('2026-03-01T00:00:00.000Z'));

    clock.advance(90_000);
    expect(clock.now().toISOString()).toBe('2026-03-01T00:01:30.000Z');

    clock.set(new Date('2027-01-01T00:00:00.000Z'));
    expect(clock.now().toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('hands out copies, so a caller cannot move the clock', () => {
    const clock = createFakeClock(new Date('2026-03-01T00:00:00.000Z'));

    clock.now().setFullYear(2000);

    expect(clock.now().getFullYear()).toBe(2026);
  });
});
