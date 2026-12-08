import { createContext, useContext } from 'react';

import { DASHBOARD_MOCK } from './config';
import { createMockRepository } from './mock/repository';
import type { AutoShutdownChange, DashboardSnapshot, HistoryQuery, HistorySeries } from './types';

// What the Painel needs from the server. The sample data and, later, the state API (E5-10, E5-12)
// both implement it, so connecting the real one changes this file and nothing on the screen.
export interface DashboardRepository {
  getSnapshot(): Promise<DashboardSnapshot>;
  getHistory(query: HistoryQuery): Promise<HistorySeries>;
  // Every new snapshot, as the state event of the stream will deliver it. Returns the unsubscribe.
  subscribe(listener: (snapshot: DashboardSnapshot) => void): () => void;
  start(): Promise<void>;
  restart(): Promise<void>;
  stop(): Promise<void>;
  discardPending(id: string): Promise<void>;
  discardAllPending(): Promise<void>;
  setAutoShutdown(change: AutoShutdownChange): Promise<void>;
}

const unavailable: DashboardRepository = {
  getSnapshot: () => Promise.reject(new Error('The dashboard state API is not connected yet')),
  getHistory: () => Promise.reject(new Error('The dashboard state API is not connected yet')),
  subscribe: () => () => undefined,
  start: () => Promise.reject(new Error('The dashboard state API is not connected yet')),
  restart: () => Promise.reject(new Error('The dashboard state API is not connected yet')),
  stop: () => Promise.reject(new Error('The dashboard state API is not connected yet')),
  discardPending: () => Promise.reject(new Error('The dashboard state API is not connected yet')),
  discardAllPending: () =>
    Promise.reject(new Error('The dashboard state API is not connected yet')),
  setAutoShutdown: () => Promise.reject(new Error('The dashboard state API is not connected yet')),
};

let shared: DashboardRepository | undefined;

// One repository for the whole page, so the sample server keeps its state between screens.
export function getDashboardRepository(): DashboardRepository {
  shared ??= DASHBOARD_MOCK ? createMockRepository() : unavailable;
  return shared;
}

export const DashboardRepositoryContext = createContext<DashboardRepository | null>(null);

export function useDashboardRepository(): DashboardRepository {
  return useContext(DashboardRepositoryContext) ?? getDashboardRepository();
}
