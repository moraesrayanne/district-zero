import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { dashboardKeys } from '../keys';
import { useDashboardRepository } from '../repository';
import type { AutoShutdownChange, HistoryQuery } from '../types';

// The server state lives in the query cache, like every other (ADR-0007). The repository pushes
// each change here, the way the state event of the stream will: nothing on screen reads the
// repository directly.
export function useDashboardSnapshot() {
  const repository = useDashboardRepository();
  const queryClient = useQueryClient();

  useEffect(
    () =>
      repository.subscribe((snapshot) => {
        queryClient.setQueryData(dashboardKeys.snapshot(), snapshot);
      }),
    [repository, queryClient],
  );

  return useQuery({
    queryKey: dashboardKeys.snapshot(),
    queryFn: () => repository.getSnapshot(),
    staleTime: Infinity,
  });
}

export function useHistory(query: HistoryQuery, serverRunning: boolean) {
  const repository = useDashboardRepository();

  return useQuery({
    queryKey: dashboardKeys.history({ ...query, serverRunning }),
    queryFn: () => repository.getHistory(query),
    staleTime: Infinity,
    placeholderData: (previous) => previous,
  });
}

// How many changes wait for the next start: the badge of "Mundo" in the menu.
export function usePendingCount(): number {
  return useDashboardSnapshot().data?.pending.length ?? 0;
}

export function useDashboardActions() {
  const repository = useDashboardRepository();

  const start = useMutation({ mutationFn: () => repository.start() });
  const restart = useMutation({ mutationFn: () => repository.restart() });
  const stop = useMutation({ mutationFn: () => repository.stop() });
  const discard = useMutation({ mutationFn: (id: string) => repository.discardPending(id) });
  const discardAll = useMutation({ mutationFn: () => repository.discardAllPending() });
  const setAutoShutdown = useMutation({
    mutationFn: (change: AutoShutdownChange) => repository.setAutoShutdown(change),
  });

  return { start, restart, stop, discard, discardAll, setAutoShutdown };
}
