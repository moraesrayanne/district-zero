import { AlertsResponse } from '@dz/shared';
import { z } from 'zod';

import { get, post } from '@/shared/api/client';

export function getAlerts(signal?: AbortSignal): Promise<AlertsResponse> {
  return get('/api/alerts', { response: AlertsResponse, signal });
}

// 204, also when the other person marked it first.
export async function acknowledgeAlert(id: string): Promise<void> {
  await post(`/api/alerts/${encodeURIComponent(id)}/ack`, { response: z.undefined() });
}
