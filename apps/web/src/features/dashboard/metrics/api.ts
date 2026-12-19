import { MetricsCurrentResponse, MetricsHistoryResponse, type MetricsRange } from '@dz/shared';

import { apiRequest } from '@/shared/api/client';

// The reading routes of the metrics (E6-03).
export const metricsApi = {
  current: (signal?: AbortSignal) =>
    apiRequest({
      method: 'GET',
      path: '/api/metrics/current',
      response: MetricsCurrentResponse,
      signal,
    }),

  history: (range: MetricsRange, signal?: AbortSignal) =>
    apiRequest({
      method: 'GET',
      path: `/api/metrics/history?range=${range}`,
      response: MetricsHistoryResponse,
      signal,
    }),
};
