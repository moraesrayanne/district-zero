import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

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

// Why the start failed and the last lines of its log (E5-08), read when the state gets there. Only
// the real server has them; the sample brings its own lines.
export function useStartFailure(enabled: boolean) {
  return useQuery({
    queryKey: dashboardKeys.startFailure(),
    queryFn: async ({ signal }) => (await serverApi.startFailure(signal)).failure,
    enabled: enabled && !DASHBOARD_MOCK,
    staleTime: Infinity,
  });
}

const CLOCK_MS = 15_000;

// The state arrives only when it changes, and its `now` is the instant of the last change, not the
// present: every duration drawn from it ("tempo ligado", "há 5 min", the time of a player) would
// stop at that instant. In the real mode the Painel counts from the clock of this computer, ticking
// on its own timer: a new snapshot (metrics, players) never restarts it. The start and the join
// times are real instants of the server, so only a clock that is badly off would show.
export function useLiveSnapshot(snapshot: DashboardSnapshot | undefined) {
  const real = !DASHBOARD_MOCK;
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!real) return;
    const timer = setInterval(() => setTick((count) => count + 1), CLOCK_MS);
    return () => clearInterval(timer);
  }, [real]);

  return useMemo(() => {
    if (!snapshot || !real) return snapshot;
    // `tick` is read only to renew the instant.
    void tick;
    return { ...snapshot, now: new Date().toISOString() };
  }, [snapshot, real, tick]);
}
