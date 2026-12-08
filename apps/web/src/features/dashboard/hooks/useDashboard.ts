import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { serverApi } from '../api';
import { DASHBOARD_MOCK } from '../config';
import { dashboardKeys } from '../keys';
import { useDashboardRepository, type PowerOptions } from '../repository';
import type { AutoShutdownChange, DashboardSnapshot, HistoryQuery } from '../types';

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
  const restart = useMutation({
    mutationFn: (options?: PowerOptions) => repository.restart(options),
  });
  const stop = useMutation({ mutationFn: (options?: PowerOptions) => repository.stop(options) });
  const discard = useMutation({ mutationFn: (id: string) => repository.discardPending(id) });
  const discardAll = useMutation({ mutationFn: () => repository.discardAllPending() });
  const setAutoShutdown = useMutation({
    mutationFn: (change: AutoShutdownChange) => repository.setAutoShutdown(change),
  });

  return { start, restart, stop, discard, discardAll, setAutoShutdown };
}

// The last lines of the log of a start that failed (E5-08), read when the state gets there. Only
// the real server has them; the sample brings its own.
export function useStartFailureLines(enabled: boolean): string[] | undefined {
  const query = useQuery({
    queryKey: dashboardKeys.startFailure(),
    queryFn: ({ signal }) => serverApi.startFailure(signal),
    enabled: enabled && !DASHBOARD_MOCK,
    staleTime: Infinity,
  });
  return query.data?.failure?.lines;
}

const MINUTE_MS = 60_000;

// The state arrives only when it changes, so "tempo ligado" would stand still: while the server is
// on the clock of the snapshot moves forward once a minute, from the moment it was received (and
// not from the clock of this computer, which may differ from the server's).
export function useLiveSnapshot(snapshot: DashboardSnapshot | undefined) {
  const [ticked, setTicked] = useState<{ source: DashboardSnapshot; elapsedMs: number } | null>(
    null,
  );
  const ticking = !DASHBOARD_MOCK && snapshot?.status === 'on';

  useEffect(() => {
    if (!ticking || !snapshot) return;
    const started = Date.now();
    const timer = setInterval(
      () => setTicked({ source: snapshot, elapsedMs: Date.now() - started }),
      MINUTE_MS,
    );
    return () => clearInterval(timer);
  }, [ticking, snapshot]);

  // The elapsed time counts only for the snapshot it was measured from.
  if (!snapshot || !ticking || ticked?.source !== snapshot) return snapshot;
  return { ...snapshot, now: new Date(Date.parse(snapshot.now) + ticked.elapsedMs).toISOString() };
}
