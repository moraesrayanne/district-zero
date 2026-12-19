import { queryOptions, type QueryClient } from '@tanstack/react-query';

import type { SessionSource } from '@/app/guards/session';

import { fetchSession } from './api';
import { authKeys } from './keys';

// The guards read the session on every navigation: this keeps them from asking the API each time.
export const SESSION_STALE_TIME_MS = 30_000;

export const sessionQueryOptions = queryOptions({
  queryKey: authKeys.session,
  queryFn: ({ signal }) => fetchSession(signal),
  staleTime: SESSION_STALE_TIME_MS,
});

export function createSessionSource(queryClient: QueryClient): SessionSource {
  return {
    // ensureQueryData alone would return a stale entry forever; this one refetches it after 30 s.
    get: () => queryClient.ensureQueryData({ ...sessionQueryOptions, revalidateIfStale: true }),
  };
}
