import { type Clock } from './clock';

export interface FakeClock extends Clock {
  advance(milliseconds: number): void;
  set(time: Date): void;
}

export function createFakeClock(start: Date = new Date('2026-01-01T12:00:00.000Z')): FakeClock {
  let current = start.getTime();

  return {
    now: () => new Date(current),
    advance: (milliseconds) => {
      current += milliseconds;
    },
    set: (time) => {
      current = time.getTime();
    },
  };
}
