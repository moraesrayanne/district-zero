import type { Role, SessionState } from '@dz/shared';
import { useQuery } from '@tanstack/react-query';

import { sessionQueryOptions } from '../session-query';

export function useSession(): SessionState | undefined {
  return useQuery(sessionQueryOptions).data;
}

// Who is signed in, for the menu. Null until the session is known, and when nobody is.
export function useSessionUser() {
  const session = useSession();
  return session?.state === 'active' ? session.user : null;
}

// The profile of whoever is signed in; null until the session is known. The API is the one that
// refuses what a profile may not do: this only decides what the screens offer.
export function useRole(): Role | null {
  return useSessionUser()?.role ?? null;
}

// True only once the session says so, so a screen that has not heard yet never shows less.
export function useIsOperator(): boolean {
  return useRole() === 'operator';
}

export function useHasActiveSession(): boolean {
  return useSession()?.state === 'active';
}
