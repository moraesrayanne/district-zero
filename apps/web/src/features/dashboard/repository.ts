import { createContext, useContext } from 'react';

import { createApiRepository } from './api-repository';
import { DASHBOARD_MOCK } from './config';
import { createMockRepository } from './mock/repository';
import type { AutoShutdownChange, DashboardSnapshot, HistoryQuery, HistorySeries } from './types';

// What the Painel needs from the server. The sample data and, later, the state API (E5-10, E5-12)
// both implement it, so connecting the real one changes this file and nothing on the screen.
export interface PowerOptions {
  confirmPlayersOnline?: boolean;
}

export interface DashboardRepository {
  getSnapshot(): Promise<DashboardSnapshot>;
  getHistory(query: HistoryQuery): Promise<HistorySeries>;
  // Every new snapshot, as the state event of the stream will deliver it. Returns the unsubscribe.
  subscribe(listener: (snapshot: DashboardSnapshot) => void): () => void;
  start(): Promise<void>;
  // `confirmPlayersOnline` is the answer to "há jogadores online": the server asks for it.
  restart(options?: PowerOptions): Promise<void>;
  stop(options?: PowerOptions): Promise<void>;
  discardPending(id: string): Promise<void>;
  discardAllPending(): Promise<void>;
  setAutoShutdown(change: AutoShutdownChange): Promise<void>;
}

let shared: DashboardRepository | undefined;

// One repository for the whole page, so the sample server keeps its state between screens.
export function getDashboardRepository(): DashboardRepository {
  shared ??= DASHBOARD_MOCK ? createMockRepository() : createApiRepository();
  return shared;
}

export const DashboardRepositoryContext = createContext<DashboardRepository | null>(null);

export function useDashboardRepository(): DashboardRepository {
  return useContext(DashboardRepositoryContext) ?? getDashboardRepository();
}
