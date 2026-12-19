import { AccountLockedDetails } from '@dz/shared';

// The lock is told to the login screen through the history entry, so it survives a reload and
// needs no query cache entry (the cache is cleared when the person leaves).
declare module '@tanstack/history' {
  interface HistoryState {
    lockedUntil?: string;
  }
}

export function validLockedUntil(value: unknown, now = Date.now()): string | null {
  const parsed = AccountLockedDetails.safeParse({ lockedUntil: value });
  if (!parsed.success) return null;
  return new Date(parsed.data.lockedUntil).getTime() > now ? parsed.data.lockedUntil : null;
}
