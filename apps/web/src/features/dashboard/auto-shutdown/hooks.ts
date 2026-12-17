import type { AutoShutdownState } from '@dz/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { DASHBOARD_MOCK } from '../config';
import { autoShutdownKeys } from '../keys';
import { useDashboardRepository } from '../repository';
import type { AutoShutdownChange, DashboardSnapshot } from '../types';

import { autoShutdownApi } from './api';
import { stopReasonOf } from './stop-reason';

// The state of the automatic shutdown lives in the query cache, like every other (ADR-0007): the
// `autoshutdown` event of the stream writes straight into it. The sample mode keeps the numbers in
// the sample snapshot, so nothing is read here.
export function useAutoShutdown() {
  return useQuery({
    queryKey: autoShutdownKeys.state(),
    queryFn: ({ signal }) => autoShutdownApi.get(signal),
    enabled: !DASHBOARD_MOCK,
    staleTime: Infinity,
  });
}

// The real state does not say why the server stopped: the automatic shutdown knows when it last
// stopped it. Until that is read the reason stays empty, so the line never guesses. The sample
// snapshot already carries its own reason.
export function useWithStopReason(snapshot: DashboardSnapshot | undefined) {
  const { data } = useAutoShutdown();

  return useMemo(() => {
    if (!snapshot || DASHBOARD_MOCK) return snapshot;
    const stopReason = data ? stopReasonOf(snapshot.stoppedAt, data.lastIdleStopAt) : null;
    return snapshot.stopReason === stopReason ? snapshot : { ...snapshot, stopReason };
  }, [snapshot, data]);
}

// The new value shows at once and goes back if the server refuses; the answer of the server (and
// the event of the other administrators) settles what is left.
export function useSetAutoShutdown() {
  const repository = useDashboardRepository();
  const queryClient = useQueryClient();
  const key = autoShutdownKeys.state();

  // Keeps the instant the state was received: the countdown is worked out from it, and a write
  // that only changes the settings must not move it.
  const write = (state: AutoShutdownState | undefined, updatedAt: number | undefined) =>
    queryClient.setQueryData<AutoShutdownState>(
      key,
      state,
      updatedAt === undefined ? undefined : { updatedAt },
    );

  return useMutation({
    mutationFn: (change: AutoShutdownChange) => repository.setAutoShutdown(change),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<AutoShutdownState>(key);
      const updatedAt = queryClient.getQueryState(key)?.dataUpdatedAt;
      if (previous) {
        write({ ...previous, settings: { ...previous.settings, ...change } }, updatedAt);
      }
      return { previous, updatedAt };
    },
    onError: (_error, _change, context) => {
      if (context?.previous) write(context.previous, context.updatedAt);
    },
    onSettled: () => {
      if (!DASHBOARD_MOCK) void queryClient.invalidateQueries({ queryKey: key });
    },
  });
}
