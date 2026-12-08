import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { worldKeys } from '../keys';
import { getWorldRepository } from '../repository';
import type { SettingValue, WorldCatalog } from '../types';

// The server state lives in the query cache, like every other (ADR-0007).
export function useWorldCatalog() {
  return useQuery({
    queryKey: worldKeys.catalog(),
    queryFn: () => getWorldRepository().getCatalog(),
    staleTime: Infinity,
    // An unreadable server is a state of the screen, with its own "Tentar de novo".
    retry: false,
  });
}

export function useSaveWorld() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (changes: Record<string, SettingValue>) => getWorldRepository().save(changes),
    onSuccess: (catalog: WorldCatalog) => {
      queryClient.setQueryData(worldKeys.catalog(), catalog);
    },
  });
}
