import {
  ChangePasswordBody,
  ConfirmTotpBody,
  ReconfigureTotpBody,
  ReconfigureTotpResponse,
  RevokeOthersResponse,
  SessionsResponse,
} from '@dz/shared';
import { z } from 'zod';

import { get, post } from '@/shared/api/client';

// None of these keeps a password or the key of the authenticator: the callers hold them in their
// own state and drop them, and nothing here goes into the query cache.

export function listSessions(signal?: AbortSignal): Promise<SessionsResponse> {
  return get('/api/account/sessions', { response: SessionsResponse, signal });
}

export async function changePassword(body: ChangePasswordBody): Promise<void> {
  await post('/api/account/password', {
    request: ChangePasswordBody,
    body,
    response: z.undefined(),
  });
}

// A POST because it creates the pending secret.
export function startTotpChange(body: ReconfigureTotpBody): Promise<ReconfigureTotpResponse> {
  return post('/api/account/totp', {
    request: ReconfigureTotpBody,
    body,
    response: ReconfigureTotpResponse,
  });
}

export async function confirmTotpChange(body: ConfirmTotpBody): Promise<void> {
  await post('/api/account/totp/confirm', {
    request: ConfirmTotpBody,
    body,
    response: z.undefined(),
  });
}

export function revokeOtherSessions(): Promise<RevokeOthersResponse> {
  return post('/api/account/sessions/revoke-others', { response: RevokeOthersResponse });
}
