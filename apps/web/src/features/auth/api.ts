import {
  FirstAccessPasswordBody,
  FirstAccessPasswordResponse,
  FirstAccessTotpConfirmBody,
  FirstAccessTotpConfirmResponse,
  FirstAccessTotpResponse,
  LoginBody,
  LoginResponse,
  SessionResponse,
  TotpBody,
  TotpResponse,
  type SessionState,
  type TotpEnrollment,
} from '@dz/shared';
import { z } from 'zod';

import { get, post } from '@/shared/api/client';

import { DEV_FAKE_SESSION, endDevSession, readDevSession } from './dev-session';

export function fetchSession(signal?: AbortSignal): Promise<SessionState> {
  if (DEV_FAKE_SESSION) return Promise.resolve(readDevSession());
  return get('/api/auth/session', { response: SessionResponse, signal });
}

export function login(body: LoginBody) {
  return post('/api/auth/login', { request: LoginBody, body, response: LoginResponse });
}

export function submitTotp(body: TotpBody): Promise<SessionState> {
  return post('/api/auth/totp', { request: TotpBody, body, response: TotpResponse });
}

export function changeFirstAccessPassword(body: FirstAccessPasswordBody): Promise<SessionState> {
  return post('/api/auth/first-access/password', {
    request: FirstAccessPasswordBody,
    body,
    response: FirstAccessPasswordResponse,
  });
}

// A POST because it may create the pending secret. Whoever calls it keeps the answer in its own
// state: it must not reach the query cache.
export function startFirstAccessTotp(): Promise<TotpEnrollment> {
  return post('/api/auth/first-access/totp', { response: FirstAccessTotpResponse });
}

export function confirmFirstAccessTotp(body: FirstAccessTotpConfirmBody): Promise<SessionState> {
  return post('/api/auth/first-access/totp/confirm', {
    request: FirstAccessTotpConfirmBody,
    body,
    response: FirstAccessTotpConfirmResponse,
  });
}

export async function logout(): Promise<void> {
  if (DEV_FAKE_SESSION) {
    endDevSession();
    return;
  }
  await post('/api/auth/logout', { response: z.undefined() });
}
