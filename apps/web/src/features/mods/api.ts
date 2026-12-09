import {
  InstalledModsResponse,
  RemovalCheckResponse,
  RemoveModRequest,
  RemoveModResponse,
  WorkshopId,
} from '@dz/shared';

import { get, post } from '@/shared/api/client';

// The ID goes into the address, so it is checked once more here: nothing but digits gets through.
function modPath(workshopId: string, action: 'removal-check' | 'remove'): string {
  return `/api/mods/${WorkshopId.parse(workshopId)}/${action}`;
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
