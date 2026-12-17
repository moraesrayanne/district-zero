import { WorldChangesBody, WorldChangesResponse, WorldResponse } from '@dz/shared';

import { get, post } from '@/shared/api/client';

export function getWorld(signal?: AbortSignal): Promise<WorldResponse> {
  return get('/api/world', { response: WorldResponse, signal });
}

export function saveWorldChanges(body: WorldChangesBody): Promise<WorldChangesResponse> {
  return post('/api/world/changes', {
    request: WorldChangesBody,
    body,
    response: WorldChangesResponse,
  });
}
