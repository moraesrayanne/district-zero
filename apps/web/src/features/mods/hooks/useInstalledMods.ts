import { useQuery } from '@tanstack/react-query';

import { getInstalledMods } from '../api';
import { modsKeys } from '../keys';

// `enabled` is false where the list is not wanted (the Painel in its sample mode).
export function useInstalledMods({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: modsKeys.installed(),
    queryFn: ({ signal }) => getInstalledMods(signal),
  });
}
