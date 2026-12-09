import type { AlertsResponse } from '@dz/shared';
import type { QueryClient } from '@tanstack/react-query';

import { alertsKeys } from './keys';

// The event brings the whole list (it is short), so it goes straight into the cache.
export function applyAlerts(data: AlertsResponse, queryClient: QueryClient) {
  queryClient.setQueryData<AlertsResponse>(alertsKeys.all, data);
}
