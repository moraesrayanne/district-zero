import type { WorkshopSearchQuery } from '@dz/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { isApiError } from '@/shared/api/errors';

import { searchWorkshop } from '../api';
import { modsKeys } from '../keys';

const RETRIES = 2;

export function useWorkshopSearch(query: WorkshopSearchQuery) {
  return useQuery({
    queryKey: modsKeys.workshop(query),
    queryFn: ({ signal }) => searchWorkshop(query, signal),
    // The list stays on screen while the next page loads, so it does not flash.
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // A Steam that does not answer is a state of the tab, not a reason to keep trying by itself.
    retry: (count, error) =>
      !(isApiError(error) && error.code === 'STEAM_UNAVAILABLE') && count < RETRIES,
  });
}
