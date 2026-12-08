import { useQuery } from '@tanstack/react-query';

import { activityKeys } from '../keys';
import { getActivityRepository } from '../repository';
import type { ActivityFilter } from '../types';

// The server state lives in the query cache, like every other (ADR-0007): nothing on screen
// reads the repository directly.
export function useActivity(filter: ActivityFilter) {
  return useQuery({
    queryKey: activityKeys.list(filter),
    queryFn: () => getActivityRepository().list(filter),
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  });
}
