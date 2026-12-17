import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/shared/api/errors';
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
      replace,
    }: {
      settings: WorldSetting[];
      edits: Record<string, SettingValue>;
      // The options where the person chose to take the place of the change of someone else.
      replace: string[];
    }) =>
      saveWorldChanges({
        changes: toWireChanges(settings, edits),
        ...(replace.length > 0 ? { replace } : {}),
      }),
    onSuccess: () => Promise.all([invalidateWorld(queryClient), invalidateChanges(queryClient)]),
    // Someone else got there first: the options are read again, so each conflict shows up.
    onError: (error) => {
      if (isApiError(error) && error.code === 'CHANGE_CONFLICT') void invalidateWorld(queryClient);
    },
  });
}
