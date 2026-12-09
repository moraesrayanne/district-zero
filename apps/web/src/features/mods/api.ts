import {
  InstallCheckResponse,
  InstallModRequest,
  InstallModResponse,
  InstalledModsResponse,
  RemovalCheckResponse,
  RemoveModRequest,
  RemoveModResponse,
  WorkshopId,
  WorkshopItemDetails,
  WorkshopSearchResult,
  type WorkshopSearchQuery,
} from '@dz/shared';

import { get, post } from '@/shared/api/client';

// The ID goes into the address, so it is checked once more here: nothing but digits gets through.
function modPath(workshopId: string, action: 'removal-check' | 'remove'): string {
  return `/api/mods/${WorkshopId.parse(workshopId)}/${action}`;
}

function workshopPath(workshopId: string, action?: 'install-check'): string {
  const path = `/api/mods/workshop/${WorkshopId.parse(workshopId)}`;
  return action ? `${path}/${action}` : path;
}

export function getInstalledMods(signal?: AbortSignal): Promise<InstalledModsResponse> {
  return get('/api/mods', { response: InstalledModsResponse, signal });
}

// What removing would meet (map, backup, dependents), read without a password.
export function getRemovalCheck(
  workshopId: string,
  signal?: AbortSignal,
): Promise<RemovalCheckResponse> {
  return get(modPath(workshopId, 'removal-check'), { response: RemovalCheckResponse, signal });
}

// The password goes in the body and nowhere else: not in the cache, not in the URL.
export function removeMod(workshopId: string, password: string): Promise<RemoveModResponse> {
  return post(modPath(workshopId, 'remove'), {
    request: RemoveModRequest,
    body: { password, acknowledgeDataLoss: true },
    response: RemoveModResponse,
  });
}

// The query goes in the address as the API reads it; an empty text is left out.
export function searchWorkshop(
  query: WorkshopSearchQuery,
  signal?: AbortSignal,
): Promise<WorkshopSearchResult> {
  const params = new URLSearchParams({
    sort: query.sort,
    page: String(query.page),
    perPage: String(query.perPage),
  });
  if (query.q) params.set('q', query.q);
  return get(`/api/mods/workshop?${params.toString()}`, { response: WorkshopSearchResult, signal });
}

export function getWorkshopItem(
  workshopId: string,
  signal?: AbortSignal,
): Promise<WorkshopItemDetails> {
  return get(workshopPath(workshopId), { response: WorkshopItemDetails, signal });
}

// What installing would meet (already installed, missing items, now or pending).
export function getInstallCheck(
  workshopId: string,
  signal?: AbortSignal,
): Promise<InstallCheckResponse> {
  return get(workshopPath(workshopId, 'install-check'), {
    response: InstallCheckResponse,
    signal,
  });
}

export function installMod(request: InstallModRequest): Promise<InstallModResponse> {
  return post('/api/mods', {
    request: InstallModRequest,
    body: request,
    response: InstallModResponse,
  });
}
