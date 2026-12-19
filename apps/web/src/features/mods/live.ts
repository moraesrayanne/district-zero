import type { DzEvent } from '@dz/shared/events';
import type { QueryClient } from '@tanstack/react-query';

import { modsKeys } from './keys';

export function invalidateInstalledMods(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: modsKeys.installed() });
}

// A start was checked: the list shows the new situation of each mod, and the screen is told which
// ones just stopped loading.
export function applyModsStatus(
  data: Extract<DzEvent, { type: 'mods.status' }>['data'],
  queryClient: QueryClient,
) {
  queryClient.setQueryData(modsKeys.newlyFailed(), data.newlyFailed);
  void invalidateInstalledMods(queryClient);
}
