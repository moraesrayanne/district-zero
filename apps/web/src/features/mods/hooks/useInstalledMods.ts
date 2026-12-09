import { useQuery } from '@tanstack/react-query';

import { getInstalledMods } from '../api';
import { modsKeys } from '../keys';

export function useInstalledMods() {
  return useQuery({
    queryKey: modsKeys.installed(),
    queryFn: ({ signal }) => getInstalledMods(signal),
  });
}
