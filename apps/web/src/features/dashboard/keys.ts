import type { HistoryQuery } from './types';

export const dashboardKeys = {
  all: ['dashboard'] as const,
  snapshot: () => [...dashboardKeys.all, 'snapshot'] as const,
  startFailure: () => ['server', 'start-failure'] as const,
  history: (query: HistoryQuery & { serverRunning: boolean }) =>
    [...dashboardKeys.all, 'history', query] as const,
};
