import type { DashboardRepository } from './repository';
import { serverApi } from './api';
import { snapshotFromApi } from './from-api';
import { sampleHistory } from './mock/history';

function notYet(what: string): Promise<never> {
  return Promise.reject(new Error(`${what} is not connected to the API yet`));
}

// The real server behind the Painel. The state and the players come from the API and arrive later
// through the stream (src/app/server-events.ts); what no endpoint covers yet is a promise to keep.
export function createApiRepository(): DashboardRepository {
  return {
    async getSnapshot() {
      const [state, players] = await Promise.all([serverApi.state(), serverApi.players()]);
      return snapshotFromApi({ state, players, previous: null });
    },
    // The metrics (E8) are still the sample's.
    getHistory: ({ metric, range }) =>
      Promise.resolve(sampleHistory({ metric, range, serverRunning: true })),
    // The stream is opened once by the shell: it writes straight into the cache.
    subscribe: () => () => undefined,
    async start() {
      await serverApi.start();
    },
    async restart(options) {
      await serverApi.restart(options?.confirmPlayersOnline ?? false);
    },
    async stop(options) {
      await serverApi.stop(options?.confirmPlayersOnline ?? false);
    },
    discardPending: () => notYet('Discarding a pending change'),
    discardAllPending: () => notYet('Discarding the pending changes'),
    setAutoShutdown: () => notYet('The automatic shutdown'),
  };
}
