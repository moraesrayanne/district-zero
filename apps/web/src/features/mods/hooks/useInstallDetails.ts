import { useQuery } from '@tanstack/react-query';

import { getInstallCheck, getWorkshopItem } from '../api';
import { modsKeys } from '../keys';

// Both are read each time the window opens and thrown away when it closes: what is missing and
// whether the server is on change from one minute to the next.
const FRESH = { staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false } as const;

export function useWorkshopItem(workshopId: string) {
  return useQuery({
    queryKey: modsKeys.workshopItem(workshopId),
    queryFn: ({ signal }) => getWorkshopItem(workshopId, signal),
    ...FRESH,
  });
}

export function useInstallCheck(workshopId: string) {
  return useQuery({
    queryKey: modsKeys.installCheck(workshopId),
    queryFn: ({ signal }) => getInstallCheck(workshopId, signal),
    ...FRESH,
  });
}
