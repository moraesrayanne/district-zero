import type { MetricsRange } from '@dz/shared';

import type { HistoryQuery } from './types';

export const dashboardKeys = {
  all: ['dashboard'] as const,
  snapshot: () => [...dashboardKeys.all, 'snapshot'] as const,
  startFailure: () => ['server', 'start-failure'] as const,
  history: (query: HistoryQuery & { serverRunning: boolean }) =>
    [...dashboardKeys.all, 'history', query] as const,
};

export const metricsKeys = {
  all: ['metrics'] as const,
  current: () => [...metricsKeys.all, 'current'] as const,
  history: (range: MetricsRange) => [...metricsKeys.all, 'history', range] as const,
};

export const autoShutdownKeys = {
  state: () => ['auto-shutdown'] as const,
};
