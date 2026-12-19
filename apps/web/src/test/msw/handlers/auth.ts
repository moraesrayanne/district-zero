import type { ErrorCode, SessionState } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse } from '../factories';

// The people the simulated API knows. The password is not compared with a stored one: a password
// that ends with BAD_PASSWORD_SUFFIX is the wrong one, any other is right.
export const BAD_PASSWORD_SUFFIX = '-bad';
export const USERS = {
  withCode: 'ana',
  firstAccess: 'novo',
  locked: 'bloqueada',
  rateLimited: 'limite',
} as const;

// What the simulated authenticator app shows.
export const CODES = { right: '123456', wrong: '000000', locks: '999999' } as const;

// The first access. The key is synthetic and low in entropy on purpose: it is a test value, and a
// random-looking one would be taken for a leaked one by the secret scanner.
export const TEMPORARY_PASSWORD = 'temporary-temporary';
export const ENROLLMENT = {
  otpauthUri: 'otpauth://totp/District%20Zero:novo?secret=ABCDEFGHAAAAAAAA&issuer=District%20Zero',
  secret: 'ABCDEFGHAAAAAAAA',
};

export const LOCKED_UNTIL = '2026-12-08T17:32:00.000Z';

const ACTIVE: SessionState = { state: 'active', user: { id: 1, username: 'admin', role: 'admin' } };

// One simulated session for the whole test; resetAuthState() puts it back before the next test.
let session: SessionState = ACTIVE;
export const authState = {
  set(next: SessionState) {
    session = next;
  },
  signedOut() {
    session = { state: 'anonymous' };
  },
  reset() {
    session = ACTIVE;
  },
};

function error(status: number, code: ErrorCode, details?: unknown) {
  return HttpResponse.json(makeErrorResponse({ code, details }), { status });
}

export const authHandlers = [
  http.get('/api/auth/session', () => HttpResponse.json(session)),

  http.post('/api/auth/login', async ({ request }) => {
    const body = (await request.json()) as { username: string; password: string };
    if (body.username === USERS.rateLimited) return error(429, 'RATE_LIMITED');
    if (body.username === USERS.locked) {
      return error(423, 'ACCOUNT_LOCKED', { lockedUntil: LOCKED_UNTIL });
    }
    if (body.password.endsWith(BAD_PASSWORD_SUFFIX)) return error(401, 'INVALID_CREDENTIALS');
    if (body.username === USERS.firstAccess) {
      session = { state: 'first_access', step: 'password' };
      return HttpResponse.json({ next: 'first_access' });
    }
    session = { state: 'totp_required' };
    return HttpResponse.json({ next: 'totp' });
  }),

  http.post('/api/auth/totp', async ({ request }) => {
    const body = (await request.json()) as { code: string };
    if (session.state !== 'totp_required') return error(401, 'UNAUTHORIZED');
    if (body.code === CODES.locks) {
      session = { state: 'anonymous' };
      return error(423, 'ACCOUNT_LOCKED', { lockedUntil: LOCKED_UNTIL });
    }
    if (body.code !== CODES.right) return error(401, 'INVALID_CODE');
    session = { state: 'active', user: { id: 2, username: 'ana', role: 'admin' } };
    return HttpResponse.json(session);
  }),

  http.post('/api/auth/first-access/password', async ({ request }) => {
    const body = (await request.json()) as { newPassword: string };
    if (session.state !== 'first_access') return error(401, 'UNAUTHORIZED');
    if (session.step !== 'password') return error(409, 'CONFLICT');
    if (body.newPassword === TEMPORARY_PASSWORD) return error(400, 'PASSWORD_REUSED');
    session = { state: 'first_access', step: 'totp' };
    return HttpResponse.json(session);
  }),

  http.post('/api/auth/first-access/totp', () => {
    if (session.state !== 'first_access') return error(401, 'UNAUTHORIZED');
    if (session.step !== 'totp') return error(409, 'CONFLICT');
    return HttpResponse.json(ENROLLMENT, { headers: { 'Cache-Control': 'no-store' } });
  }),

  http.post('/api/auth/first-access/totp/confirm', async ({ request }) => {
    const body = (await request.json()) as { code: string };
    if (session.state !== 'first_access') return error(401, 'UNAUTHORIZED');
    if (session.step !== 'totp') return error(409, 'CONFLICT');
    if (body.code === CODES.locks) {
      session = { state: 'anonymous' };
      return error(423, 'ACCOUNT_LOCKED', { lockedUntil: LOCKED_UNTIL });
    }
    if (body.code !== CODES.right) return error(400, 'INVALID_CODE');
    session = { state: 'active', user: { id: 3, username: 'novo', role: 'admin' } };
    return HttpResponse.json(session);
  }),

  http.post('/api/auth/logout', () => {
    session = { state: 'anonymous' };
    return new HttpResponse(null, { status: 204 });
  }),
];
