import type { ErrorCode, SessionInfo } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse, makeSessionInfo } from '../factories';
import { BAD_PASSWORD_SUFFIX, CODES, ENROLLMENT } from './auth';

// A password that ends with BAD_PASSWORD_SUFFIX is the wrong one; this one gets the account locked.
export const LOCKING_PASSWORD = 'locks-the-account';
export const REUSED_NEW_PASSWORD = 'the-current-password';

// The sessions of the simulated account: the one in use and two others. accountState.reset() puts
// them back before the next test.
function initialSessions(): SessionInfo[] {
  return [
    makeSessionInfo({ id: 1, current: true, lastUsedAt: new Date().toISOString() }),
    makeSessionInfo({ id: 2, browser: 'Safari', os: 'iOS' }),
    makeSessionInfo({ id: 3, browser: 'Firefox', os: 'Linux' }),
  ];
}

let sessions = initialSessions();
export const accountState = {
  sessions: () => sessions,
  set(next: SessionInfo[]) {
    sessions = next;
  },
  reset() {
    sessions = initialSessions();
  },
};

function error(status: number, code: ErrorCode, details?: unknown) {
  return HttpResponse.json(makeErrorResponse({ code, details }), { status });
}

// Wrong and locking passwords answer as the API does on any route that asks for the password.
function refusePassword(password: string) {
  if (password === LOCKING_PASSWORD) {
    const lockedUntil = new Date(Date.now() + 15 * 60_000).toISOString();
    return error(423, 'ACCOUNT_LOCKED', { lockedUntil });
  }
  if (password.endsWith(BAD_PASSWORD_SUFFIX)) return error(403, 'INVALID_PASSWORD');
  return undefined;
}

export const accountHandlers = [
  http.get('/api/account/sessions', () => HttpResponse.json({ sessions })),

  http.post('/api/account/password', async ({ request }) => {
    const body = (await request.json()) as { password: string; newPassword: string };
    const refused = refusePassword(body.password);
    if (refused) return refused;
    if (body.newPassword === REUSED_NEW_PASSWORD) return error(400, 'PASSWORD_REUSED');
    sessions = sessions.filter((session) => session.current);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/account/totp', async ({ request }) => {
    const body = (await request.json()) as { password: string };
    const refused = refusePassword(body.password);
    if (refused) return refused;
    return HttpResponse.json(ENROLLMENT, { headers: { 'Cache-Control': 'no-store' } });
  }),

  http.post('/api/account/totp/confirm', async ({ request }) => {
    const body = (await request.json()) as { code: string };
    if (body.code === CODES.locks) {
      const lockedUntil = new Date(Date.now() + 15 * 60_000).toISOString();
      return error(423, 'ACCOUNT_LOCKED', { lockedUntil });
    }
    if (body.code !== CODES.right) return error(400, 'INVALID_CODE');
    sessions = sessions.filter((session) => session.current);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/account/sessions/revoke-others', () => {
    const revoked = sessions.filter((session) => !session.current).length;
    sessions = sessions.filter((session) => session.current);
    return HttpResponse.json({ revoked });
  }),
];
