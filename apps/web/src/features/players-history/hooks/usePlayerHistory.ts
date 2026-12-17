import { useInfiniteQuery } from '@tanstack/react-query';

import { playerHistoryApi } from '../api';
import { playerHistoryKeys } from '../keys';

// The visits live in the query cache like every other server state (ADR-0007). "Carregar mais"
// asks for the next page by the cursor of the last one.
export function usePlayerHistory(days: number) {
  return useInfiniteQuery({
    queryKey: playerHistoryKeys.list(days),
    queryFn: ({ pageParam, signal }) => playerHistoryApi.list(days, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
  });
}
