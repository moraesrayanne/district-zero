import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { activityApi } from '../api';
import { activityKeys } from '../keys';

// The timeline lives in the query cache like every other server state (ADR-0007). "Carregar mais"
// asks for the next page by the cursor of the last one; the `activity` event refreshes them all.
export function useActivityTimeline() {
  return useInfiniteQuery({
    queryKey: activityKeys.timeline(),
    queryFn: ({ pageParam, signal }) => activityApi.list(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
  });
}

export function useLatestActivity(enabled = true) {
  return useQuery({
    queryKey: activityKeys.latest(),
    queryFn: async ({ signal }) => (await activityApi.list(undefined, signal, 1)).items[0] ?? null,
    enabled,
    staleTime: 30_000,
  });
}
