import { useQuery } from '@tanstack/react-query';

import { getRemovalCheck } from '../api';
import { modsKeys } from '../keys';

// Read each time the dialog opens and thrown away when it closes: the map, the backup and the
// dependents change with the server, so an old answer is never shown.
export function useRemovalCheck(workshopId: string) {
  return useQuery({
    queryKey: modsKeys.removalCheck(workshopId),
    queryFn: ({ signal }) => getRemovalCheck(workshopId, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
