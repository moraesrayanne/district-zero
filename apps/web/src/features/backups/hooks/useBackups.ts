import { useQuery } from '@tanstack/react-query';

import { backupsKeys } from '../keys';
import { getBackupsRepository } from '../repository';

// The server state lives in the query cache, like every other (ADR-0007): nothing on screen
// reads the repository directly.
export function useBackupsOverview() {
  return useQuery({
    queryKey: backupsKeys.overview(),
    queryFn: () => getBackupsRepository().getOverview(),
    staleTime: Infinity,
  });
}
