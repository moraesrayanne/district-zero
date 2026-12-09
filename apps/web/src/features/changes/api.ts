import {
  DiscardAllResponse,
  PendingChangesResponse,
  UndoBody,
  UndoPreviewResponse,
  UndoResponse,
} from '@dz/shared';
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

// What undoing would do, read without a password.
export function getUndoPreview(signal?: AbortSignal): Promise<UndoPreviewResponse> {
  return get('/api/changes/undo', { response: UndoPreviewResponse, signal });
}

// The password goes in the body and nowhere else: not in the cache, not in the URL.
export function undoLastChanges(password: string): Promise<UndoResponse> {
  return post('/api/changes/undo', {
    request: UndoBody,
    body: { password },
    response: UndoResponse,
  });
}
