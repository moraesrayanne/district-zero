import type { HistoryQuery } from './types';

export const dashboardKeys = {
  all: ['dashboard'] as const,
  snapshot: () => [...dashboardKeys.all, 'snapshot'] as const,
  history: (query: HistoryQuery & { serverRunning: boolean }) =>
    [...dashboardKeys.all, 'history', query] as const,
};
