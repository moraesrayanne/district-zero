// Port for "what time is it", so code that depends on time can run against a fake in tests.
export interface Clock {
  now(): Date;
}

export function createSystemClock(): Clock {
  return { now: () => new Date() };
}
