import type { SessionState } from '@dz/shared';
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

export function useHasActiveSession(): boolean {
  return useSession()?.state === 'active';
}
