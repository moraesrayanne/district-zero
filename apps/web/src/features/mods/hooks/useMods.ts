import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { SteamUnavailableError } from '../errors';
import { modsKeys } from '../keys';
import { getModsRepository } from '../repository';
import type { InstallRequest, RemoveRequest, WorkshopQuery } from '../types';

// The server state lives in the query cache, like every other (ADR-0007): nothing on screen
// reads the repository directly.
export function useWorkshop(query: WorkshopQuery) {
  return useQuery({
    queryKey: modsKeys.workshop(query),
    queryFn: () => getModsRepository().searchWorkshop(query),
    placeholderData: (previous) => previous,
    staleTime: 30_000,
    // A Steam that does not answer is a state of the screen, not a reason to try again by itself.
    retry: (count, error) => !(error instanceof SteamUnavailableError) && count < 2,
  });
}

export function useModsOverview() {
  return useQuery({
    queryKey: modsKeys.overview(),
    queryFn: () => getModsRepository().getOverview(),
    staleTime: Infinity,
  });
}

export function useModsActions() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: modsKeys.overview() });

  const lookup = useMutation({
    mutationFn: (workshopId: string) => getModsRepository().findByWorkshopId(workshopId),
  });
  const install = useMutation({
    mutationFn: (request: InstallRequest) => getModsRepository().install(request),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (request: RemoveRequest) => getModsRepository().remove(request),
    onSuccess: refresh,
  });
  const checkUpdates = useMutation({ mutationFn: () => getModsRepository().checkUpdates() });

  return { lookup, install, remove, checkUpdates };
}
