import { ErrorResponse, SessionState } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { buildApp } from '../../app/http';
import { type ActivityService } from '../activity';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { type FirstAccessService } from './first-access-service';
import { type LoginService } from './login-service';
import { CLEANUP_INTERVAL_MS, createAuthRoutes } from './routes';

const DAY = 24 * 60 * 60 * 1000;

// The login and the first access have their own test files; these routes do not touch them.
const login: LoginService = {
  login: () => Promise.reject(new Error('not used')),
  completeLogin: () => Promise.reject(new Error('not used')),
};
const firstAccess: FirstAccessService = {
  changePassword: () => Promise.reject(new Error('not used')),
  startTotp: () => Promise.reject(new Error('not used')),
  confirmTotp: () => Promise.reject(new Error('not used')),
};

let fixture: SecurityFixture;
let app: ReturnType<typeof buildApp>;
let record: Mock<ActivityService['record']>;
let userId: number;

beforeEach(async () => {
  fixture = createSecurityFixture();
  record = vi.fn<ActivityService['record']>(() => Promise.resolve());
  app = buildApp({
    routes: [
      createAuthRoutes({ sessions: fixture.sessions, login, firstAccess, activity: { record } }),
    ],
    protection: fixture.protection,
  });
  userId = fixture.addUser('ana');
  await app.ready();
});

afterEach(async () => {
  await app.close();
  fixture.cleanup();
  vi.useRealTimers();
});

const sessionState = async (cookie?: string) => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/auth/session',
    headers: cookie === undefined ? {} : { cookie },
  });
  expect(response.statusCode).toBe(200);
  return { state: SessionState.parse(response.json()), response };
};

describe('GET /api/auth/session', () => {
  it('says anonymous without a cookie', async () => {
    expect((await sessionState()).state).toEqual({ state: 'anonymous' });
  });

  it('says anonymous, with no reason, for a token it does not know', async () => {
    const { state, response } = await sessionState(`__Host-dz_session=${'A'.repeat(43)}`);

    expect(state).toEqual({ state: 'anonymous' });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('says expired and clears the cookie once the session has run out', async () => {
    const cookie = await fixture.signIn(userId);
    fixture.clock.advance(30 * DAY);

    const { state, response } = await sessionState(cookie);

    expect(state).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(String(response.headers['set-cookie'])).toContain('Max-Age=0');
  });

  it('says totp_required for a session that waits for the code', async () => {
    const { state } = await sessionState(await fixture.signIn(userId, 'totp_required'));

    expect(state).toEqual({ state: 'totp_required' });
  });

  it('says first_access with the step the account is at', async () => {
    const fresh = fixture.addUser('novo');
    fixture.database.client
      .prepare('UPDATE users SET must_change_password = 1 WHERE id = ?')
      .run(fresh);

    const password = await sessionState(await fixture.signIn(fresh, 'first_access'));
    const totp = await sessionState(await fixture.signIn(userId, 'first_access'));

    expect(password.state).toEqual({ state: 'first_access', step: 'password' });
    expect(totp.state).toEqual({ state: 'first_access', step: 'totp' });
  });

  it('says active with the user, and nothing else about them', async () => {
    const { state, response } = await sessionState(await fixture.signIn(userId));

    expect(state).toEqual({
      state: 'active',
      user: { id: userId, username: 'ana', role: 'admin' },
    });
    expect(JSON.stringify(response.json())).not.toMatch(/token|hash|stage/i);
  });

  it('tells the profile of an Operator', async () => {
    const bia = fixture.addUser('bia', 'operator');

    const { state } = await sessionState(await fixture.signIn(bia));

    expect(state).toEqual({
      state: 'active',
      user: { id: bia, username: 'bia', role: 'operator' },
    });
  });
});

describe('POST /api/auth/logout', () => {
  const logout = (
    cookie?: string,
    headers: Record<string, string> = fixture.browserHeaders(cookie),
  ) => app.inject({ method: 'POST', url: '/api/auth/logout', headers });

  it('ends the session, clears the cookie and answers 204', async () => {
    const cookie = await fixture.signIn(userId);

    const response = await logout(cookie);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(String(response.headers['set-cookie'])).toMatch(/^__Host-dz_session=;.*Max-Age=0/);
    expect(fixture.database.client.prepare('SELECT revoked_reason FROM sessions').get()).toEqual({
      revoked_reason: 'logout',
    });
    expect((await sessionState(cookie)).state).toEqual({ state: 'anonymous', reason: 'expired' });
  });

  it('records auth.logout for the user when the session was active', async () => {
    await logout(await fixture.signIn(userId));

    expect(record).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledWith({
      actor: userId,
      action: 'auth.logout',
      ip: expect.any(String) as string,
    });
  });

  it('does not record a logout for a login that was never finished', async () => {
    const response = await logout(await fixture.signIn(userId, 'totp_required'));

    expect(response.statusCode).toBe(204);
    expect(record).not.toHaveBeenCalled();
  });

  it('answers 204 without a session too, and clears the cookie anyway', async () => {
    const response = await logout(undefined, fixture.browserHeaders());

    expect(response.statusCode).toBe(204);
    expect(record).not.toHaveBeenCalled();
    expect(String(response.headers['set-cookie'])).toContain('Max-Age=0');
  });

  it('answers 204 for a cookie that had already expired', async () => {
    const cookie = await fixture.signIn(userId);
    fixture.clock.advance(31 * DAY);

    expect((await logout(cookie)).statusCode).toBe(204);
  });

  it('is refused without the CSRF header', async () => {
    const cookie = await fixture.signIn(userId);

    const response = await logout(cookie, { cookie });

    expect(response.statusCode).toBe(403);
    expect(ErrorResponse.parse(response.json()).code).toBe('CSRF_REJECTED');
    expect((await sessionState(cookie)).state.state).toBe('active');
  });
});

describe('the cleanup of old sessions', () => {
  it('runs when the app starts and then every 24 hours', async () => {
    await app.close();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const deleteStale = vi.fn(() => Promise.resolve(0));
    const timed = buildApp({
      routes: [
        createAuthRoutes({
          sessions: { ...fixture.sessions, deleteStale },
          login,
          firstAccess,
          activity: { record },
        }),
      ],
      protection: fixture.protection,
    });

    await timed.ready();
    expect(deleteStale).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(CLEANUP_INTERVAL_MS);
    expect(deleteStale).toHaveBeenCalledTimes(2);

    await timed.close();
    await vi.advanceTimersByTimeAsync(CLEANUP_INTERVAL_MS);
    expect(deleteStale).toHaveBeenCalledTimes(2);
  });

  it('only logs a failure: the app keeps starting', async () => {
    await app.close();
    const deleteStale = vi.fn(() => Promise.reject(new Error('banco ocupado')));
    const failing = buildApp({
      routes: [
        createAuthRoutes({
          sessions: { ...fixture.sessions, deleteStale },
          login,
          firstAccess,
          activity: { record },
        }),
      ],
      protection: fixture.protection,
    });

    await expect(failing.ready()).resolves.toBeDefined();
    await failing.close();
  });
});
