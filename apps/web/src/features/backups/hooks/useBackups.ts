import { useQuery } from '@tanstack/react-query';

import { formatBytes } from '@/shared/utils/number';

import { getBackups, getCurrentMetrics } from '../api';
import { backupsKeys } from '../keys';
import { viewOf } from '../view';

// While a backup runs there is no event for it to end, only the alert that changes: this timer is
// the net under it.
export const RUNNING_REFRESH_MS = 30_000;

// The server state lives in the query cache, like every other (ADR-0007). The `alerts` event
// invalidates it (src/app/server-events.ts).
export function useBackups() {
  return useQuery({
    queryKey: backupsKeys.runs(),
    queryFn: async ({ signal }) => viewOf(await getBackups(signal)),
    staleTime: Infinity,
    refetchInterval: (query) => (query.state.data?.running ? RUNNING_REFRESH_MS : false),
  });
}

// "41,2 GB de 80,0 GB", or null when the API has no recent sample of the disk.
export function useDiskUsage() {
  return useQuery({
    queryKey: backupsKeys.disk(),
    queryFn: async ({ signal }) => {
      const { sample } = await getCurrentMetrics(signal);
      if (sample === null || sample.diskUsed === null || sample.diskTotal === null) return null;
      return `${formatBytes(sample.diskUsed)} de ${formatBytes(sample.diskTotal)}`;
    },
    staleTime: 60_000,
  });
}
