import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { invalidateChanges } from '@/features/changes';

import { getWorld, saveWorldChanges } from '../api';
import { worldKeys } from '../keys';
import { invalidateWorld } from '../live';
import { toCatalog, toWireChanges } from '../mapper';
import type { SettingValue, WorldSetting } from '../types';

// The server state lives in the query cache, like every other (ADR-0007).
export function useWorldCatalog() {
  return useQuery({
    queryKey: worldKeys.options(),
    queryFn: ({ signal }) => getWorld(signal),
    select: toCatalog,
    // An unreadable file is a state of the screen, with its own "Tentar de novo".
    retry: false,
  });
}

export function useSaveWorld() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      settings,
      edits,
    }: {
      settings: WorldSetting[];
      edits: Record<string, SettingValue>;
    }) => saveWorldChanges({ changes: toWireChanges(settings, edits) }),
    onSuccess: () => Promise.all([invalidateWorld(queryClient), invalidateChanges(queryClient)]),
  });
}
