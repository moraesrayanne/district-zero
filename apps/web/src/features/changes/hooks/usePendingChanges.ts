import { useQuery } from '@tanstack/react-query';

import { getPendingChanges } from '../api';
import { changesKeys } from '../keys';

export function usePendingChanges({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: changesKeys.pending(),
    queryFn: ({ signal }) => getPendingChanges(signal),
    select: (data) => data.pending,
  });
}
