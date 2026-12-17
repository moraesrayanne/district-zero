import type { WorldResponse } from '@dz/shared';
import { useQuery } from '@tanstack/react-query';

import { getWorld } from '../api';
import { worldKeys } from '../keys';

export interface WorldSummary {
  options: number;
  changedFromDefault: number;
}

// The two numbers of the shortcut of the Painel. An option without a default, or read only, is
// never "alterada".
export function summarizeWorld(response: WorldResponse): WorldSummary {
  const settings = response.categories.flatMap(({ groups }) =>
    groups.flatMap(({ settings: list }) => list),
  );
  return {
    options: response.categories.reduce((sum, { count }) => sum + count, 0),
    changedFromDefault: settings.filter(
      (setting) =>
        setting.readOnly === undefined &&
        setting.default !== undefined &&
        String(setting.value) !== String(setting.default),
    ).length,
  };
}

// Shares the cache of the screen: the options are read once for the shortcut and the Mundo.
export function useWorldSummary({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: worldKeys.options(),
    queryFn: ({ signal }) => getWorld(signal),
    select: summarizeWorld,
    retry: false,
  });
}
