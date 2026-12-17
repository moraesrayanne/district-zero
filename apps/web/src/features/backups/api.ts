import { BackupsResponse, MetricsCurrentResponse } from '@dz/shared';

import { get } from '@/shared/api/client';

export function getBackups(signal?: AbortSignal): Promise<BackupsResponse> {
  return get('/api/backups', { response: BackupsResponse, signal });
}

// The disk of the server comes with the latest sample of the metrics, which the Painel measures.
export function getCurrentMetrics(signal?: AbortSignal): Promise<MetricsCurrentResponse> {
  return get('/api/metrics/current', { response: MetricsCurrentResponse, signal });
}
