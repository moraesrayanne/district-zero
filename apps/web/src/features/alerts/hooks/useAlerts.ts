import { useQuery } from '@tanstack/react-query';

import { getAlerts } from '../api';
import { alertsKeys } from '../keys';

// The event `alerts` writes the whole list into this cache, so there is no polling: the read here
// is the first one and the one after a reconnection.
export function useAlerts() {
  return useQuery({
    queryKey: alertsKeys.all,
    queryFn: ({ signal }) => getAlerts(signal),
    select: (data) => data.alerts,
  });
}
