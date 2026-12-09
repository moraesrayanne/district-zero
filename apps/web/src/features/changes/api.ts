import { DiscardAllResponse, PendingChangesResponse } from '@dz/shared';
import { z } from 'zod';

import { del, get, post } from '@/shared/api/client';

export function getPendingChanges(signal?: AbortSignal): Promise<PendingChangesResponse> {
  return get('/api/changes', { response: PendingChangesResponse, signal });
}

export async function discardChange(id: number): Promise<void> {
  await del(`/api/changes/${id}`, { response: z.undefined() });
}

export function discardAllChanges(): Promise<DiscardAllResponse> {
  return post('/api/changes/discard-all', { response: DiscardAllResponse });
}
