import type {
  MetricsSampleEvent,
  PlayersEvent,
  ServerProgressEvent,
  ServerStateEvent,
} from '@dz/shared/events';
import type { MetricsHistoryResponse } from '@dz/shared';
import type { QueryClient } from '@tanstack/react-query';

import { snapshotFromApi, withPlayers, withStep } from './from-api';
import { dashboardKeys, metricsKeys } from './keys';
import { appendSample } from './metrics/append-sample';
import type { DashboardSnapshot } from './types';

// What the stream writes into the cache (ADR-0005): the whole state replaces the one on screen. An
// event that comes before the first read is dropped: that read will bring the same information.

function update(
  queryClient: QueryClient,
  change: (snapshot: DashboardSnapshot) => DashboardSnapshot,
) {
  queryClient.setQueryData<DashboardSnapshot>(dashboardKeys.snapshot(), (snapshot) =>
    snapshot === undefined ? undefined : change(snapshot),
  );
}

export function applyServerState(state: ServerStateEvent['data'], queryClient: QueryClient) {
  update(queryClient, (snapshot) => snapshotFromApi({ state, players: null, previous: snapshot }));
  // The reason of a failed start is read once the state gets there.
  if (state.status === 'failed') {
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.startFailure() });
  }
}

export function applyServerProgress(
  progress: ServerProgressEvent['data'],
  queryClient: QueryClient,
) {
  update(queryClient, (snapshot) => withStep(snapshot, progress.step));
}

export function applyPlayers(players: PlayersEvent['data'], queryClient: QueryClient) {
  update(queryClient, (snapshot) => withPlayers(snapshot, players));
}

// The current numbers are replaced, and the sample goes to the end of the 1 h series. The other
// series (24 h and 7 d) are read again by their own timer, so nothing is written to them. A sample
// that comes before the series was read is dropped by it: that read will bring the same point.
export function applyMetricsSample(sample: MetricsSampleEvent['data'], queryClient: QueryClient) {
  queryClient.setQueryData(metricsKeys.current(), sample);
  queryClient.setQueryData<MetricsHistoryResponse>(metricsKeys.history('1h'), (history) =>
    history === undefined ? undefined : appendSample(history, sample),
  );
}
