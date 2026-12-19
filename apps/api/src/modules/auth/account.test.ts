import { randomBytes } from 'node:crypto';
import {
  ErrorResponse,
  ReconfigureTotpResponse,
  RevokeOthersResponse,
  SessionState,
  SessionsResponse,
} from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, TEST_ORIGIN, type SecurityFixture } from '../../app/test-support';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import {
  createAccount,
  createAccountRoutes,
  createAuth,
  createAuthRoutes,
  createFirstAccess,
  createLogin,
  createPasswordConfirmation,
} from './index';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from './login-service';
import { createUserRepository } from './repository';
import { PENDING_TOTP_TTL_MS } from './service';
import { base32Decode, base32Encode, generateTotp, timeStep } from './totp';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const KEY = Buffer.alloc(32, 5).toString('base64');
const OLD_SECRET = Buffer.from(Array.from({ length: 20 }, (_, i) => (i * 7 + 3) % 256));

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const FIREFOX_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const hasher = createPasswordHasher({ params: { memory: 64, passes: 1, parallelism: 1 } });
// Generated, never written down: the values only exist while the suite runs.
const randomText = () => randomBytes(12).toString('base64url');

let fixture: SecurityFixture;
let logs: ReturnType<typeof createCapturedLogger>;
let app: ReturnType<typeof buildApp>;
let password: string;
let anaId: number;
let currentId: number;
let current: string;

// The system date follows the fake clock, for the code of the authenticator and the rate limit.
function advance(milliseconds: number) {
  fixture.clock.advance(milliseconds);
  vi.setSystemTime(fixture.clock.now());
}

async function openSession(userId: number, userAgent: string) {
  const { token } = await fixture.sessions.create(userId, 'active', {
    ip: '203.0.113.50',
    userAgent,
  });
  return `__Host-dz_session=${token}`;
}

beforeEach(async () => {
  fixture = createSecurityFixture();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(fixture.clock.now());
  logs = createCapturedLogger({ env: 'test', logLevel: 'trace' });
  password = randomText();
  const { db } = fixture.database;

  const user = await createUserRepository(db).create({
    username: 'ana',
    passwordHash: await hasher.hash(password),
    mustChangePassword: false,
    temporaryPasswordExpiresAt: null,
    now: fixture.clock.now(),
  });
  anaId = user.id;
  fixture.database.client
    .prepare('UPDATE users SET totp_secret = ? WHERE id = ?')
    .run(createSecretCipher(KEY).encrypt(base32Encode(OLD_SECRET)), anaId);

  const { sessions, clock } = fixture;
  const activity = createActivity(db, { clock, events: new EventBus(), logger: logs.logger });
  const auth = createAuth(db, { clock, activity, hasher, cipher: createSecretCipher(KEY) });
  const login = createLogin(db, { auth, sessions, hasher, clock, activity, logger: logs.logger });
  const firstAccess = createFirstAccess(db, { auth, sessions, hasher, clock, activity });
  const account = createAccount(db, { auth, sessions, hasher, clock, activity });
  const passwordConfirmation = createPasswordConfirmation(db, {
    hasher,
    sessions,
    clock,
    activity,
  });
  app = buildApp({
    logger: logs.logger,
    routes: [
      createAuthRoutes({ sessions, login, firstAccess, activity }),
      createAccountRoutes({ account, passwordConfirmation }),
    ],
    protection: { sessions, publicOrigin: TEST_ORIGIN },
  });
  await app.ready();

  current = await openSession(anaId, CHROME_WINDOWS);
  currentId = sessionRows().find((row) => row.revoked_at === null)?.id ?? 0;
});

afterEach(async () => {
  await app.close();
  fixture.cleanup();
  vi.useRealTimers();
});

type Reply = Awaited<ReturnType<typeof app.inject>>;

const post = (url: string, payload?: object, cookie = current) =>
  app.inject({ method: 'POST', url, headers: fixture.browserHeaders(cookie), payload });
const get = (url: string, cookie = current) =>
  app.inject({ method: 'GET', url, headers: { cookie } });

const changePassword = (newPassword: string, typed = password, cookie = current) =>
  post('/api/account/password', { password: typed, newPassword }, cookie);
const startTotp = (typed = password, cookie = current) =>
  post('/api/account/totp', { password: typed }, cookie);
const confirmTotp = (code: string, cookie = current) =>
  post('/api/account/totp/confirm', { code }, cookie);
const login = (secret: string) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: fixture.browserHeaders(),
    payload: { username: 'ana', password: secret },
  });
const sendCode = (code: string, cookie: string) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/totp',
    headers: fixture.browserHeaders(cookie),
    payload: { code },
  });

const errorOf = (response: Reply) => ErrorResponse.parse(response.json());
const cookieOf = (response: Reply) => {
  const found = response.cookies.find((cookie) => cookie.name === '__Host-dz_session');
  return found && found.value !== '' ? `__Host-dz_session=${found.value}` : undefined;
};
const stateOf = async (cookie: string) =>
  SessionState.parse((await get('/api/auth/session', cookie)).json());
const codeFor = (secret: Buffer | string, offset = 0) =>
  generateTotp(
    typeof secret === 'string' ? base32Decode(secret) : secret,
    timeStep(fixture.clock.now()) + offset,
  );

interface SessionRowSql {
  id: number;
  user_id: number;
  revoked_at: number | null;
  revoked_reason: string | null;
}
const sessionRows = () =>
  fixture.database.client
    .prepare('SELECT id, user_id, revoked_at, revoked_reason FROM sessions ORDER BY id')
    .all() as unknown as SessionRowSql[];
const userRow = () =>
  fixture.database.client
    .prepare(
      'SELECT password_hash, password_changed_at, failed_attempts, locked_until, totp_pending_secret FROM users WHERE id = ?',
    )
    .get(anaId) as {
    password_hash: string;
    password_changed_at: number;
    failed_attempts: number;
    locked_until: number | null;
    totp_pending_secret: string | null;
  };
const activityRows = () =>
  (
    fixture.database.client
      .prepare('SELECT actor_user_id, action, details, ip FROM activity ORDER BY id')
      .all() as {
      actor_user_id: number | null;
      action: string;
      details: string;
      ip: string | null;
    }[]
  ).map((row) => ({ ...row, details: JSON.parse(row.details) as Record<string, unknown> }));

describe('POST /api/account/password', () => {
  it('changes the password: the new one signs in, the old one does not', async () => {
    const newPassword = randomText();

    const response = await changePassword(newPassword);

    expect(response.statusCode).toBe(204);
    expect((await login(newPassword)).statusCode).toBe(200);
    const old = await login(password);
    expect(old.statusCode).toBe(400);
    expect(errorOf(old).code).toBe('INVALID_CREDENTIALS');
  });

  it('ends the other sessions of the person, keeps the current one with a new token', async () => {
    const other = await openSession(anaId, FIREFOX_MAC);
    const third = await openSession(anaId, SAFARI_IPHONE);
    const bobId = fixture.addUser('bob');
    const bob = await fixture.signIn(bobId);

    const response = await changePassword(randomText());

    const renewed = cookieOf(response);
    expect(renewed).toBeDefined();
    expect(renewed).not.toBe(current);
    expect(await stateOf(renewed as string)).toMatchObject({ state: 'active' });
    // The token that was in the cookie is worth nothing now.
    expect(await stateOf(current)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(await stateOf(other)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(await stateOf(third)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(await stateOf(bob)).toMatchObject({ state: 'active' });
    const reasons = sessionRows()
      .filter((row) => row.user_id === anaId)
      .map((row) => row.revoked_reason);
    expect(reasons.sort()).toEqual([null, 'password_changed', 'password_changed', 'promoted']);
    expect(sessionRows().find((row) => row.user_id === bobId)?.revoked_at).toBeNull();
  });

  it('stamps the change and records it in the Atividade, without any password', async () => {
    await openSession(anaId, FIREFOX_MAC);
    advance(DAY);
    const newPassword = randomText();

    await changePassword(newPassword);

    expect(userRow().password_changed_at).toBe(fixture.clock.now().getTime());
    expect(activityRows()).toEqual([
      {
        actor_user_id: anaId,
        action: 'auth.password_changed',
        details: { sessionsEnded: 1 },
        ip: expect.any(String) as string,
      },
    ]);
    const everywhere = JSON.stringify(activityRows()) + logs.text();
    expect(everywhere).not.toContain(password);
    expect(everywhere).not.toContain(newPassword);
  });

  it('refuses a wrong current password with 403 and changes nothing', async () => {
    const other = await openSession(anaId, FIREFOX_MAC);
    const before = userRow();

    const response = await changePassword(randomText(), `${password}x`);

    expect(response.statusCode).toBe(403);
    expect(errorOf(response).code).toBe('INVALID_PASSWORD');
    expect(userRow().password_hash).toBe(before.password_hash);
    expect(await stateOf(other)).toMatchObject({ state: 'active' });
    expect(await stateOf(current)).toMatchObject({ state: 'active' });
    expect(activityRows().map((row) => row.action)).toEqual(['auth.password_confirm_failed']);
  });

  it('refuses a new password equal to the current one with PASSWORD_REUSED', async () => {
    const other = await openSession(anaId, FIREFOX_MAC);
    const before = userRow();

    const response = await changePassword(password);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('PASSWORD_REUSED');
    expect(userRow().password_hash).toBe(before.password_hash);
    expect(await stateOf(other)).toMatchObject({ state: 'active' });
    expect(activityRows()).toEqual([]);
  });

  it('refuses a new password that is too short, or a body without it', async () => {
    const short = await changePassword('short');
    const missing = await post('/api/account/password', { password });

    expect(short.statusCode).toBe(400);
    expect(errorOf(short).code).toBe('VALIDATION_ERROR');
    expect(missing.statusCode).toBe(400);
    expect(errorOf(missing).code).toBe('VALIDATION_ERROR');
    expect(activityRows()).toEqual([]);
  });

  it('counts wrong passwords with the login and locks the account on the fifth', async () => {
    for (let attempt = 1; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
      expect((await changePassword(randomText(), `${password}x`)).statusCode).toBe(403);
    }

    const fifth = await changePassword(randomText(), `${password}x`);
    expect(fifth.statusCode).toBe(423);

    // Locked: not even the right password changes it, and the open session keeps working.
    expect((await changePassword(randomText())).statusCode).toBe(423);
    expect(await stateOf(current)).toMatchObject({ state: 'active' });
    advance(LOCKOUT_MS);
    expect((await changePassword(randomText())).statusCode).toBe(204);
  });

  it('needs an active session', async () => {
    const none = await app.inject({
      method: 'POST',
      url: '/api/account/password',
      headers: fixture.browserHeaders(),
      payload: { password, newPassword: randomText() },
    });
    const halfway = await fixture.signIn(anaId, 'totp_required');
    const incomplete = await changePassword(randomText(), password, halfway);

    expect(none.statusCode).toBe(401);
    expect(incomplete.statusCode).toBeGreaterThanOrEqual(401);
    expect(incomplete.statusCode).toBeLessThan(500);
    expect(userRow().password_changed_at).toBeLessThanOrEqual(fixture.clock.now().getTime());
    expect((await login(password)).statusCode).toBe(200);
  });
});

describe('POST /api/account/totp and POST /api/account/totp/confirm', () => {
  it('keeps the old code working until the confirmation, then only the new one', async () => {
    const started = await startTotp();
    expect(started.statusCode).toBe(200);
    expect(started.headers['cache-control']).toBe('no-store');
    const { secret, otpauthUri } = ReconfigureTotpResponse.parse(started.json());
    expect(otpauthUri).toContain(secret);

    // Before the confirmation the old authenticator still signs in.
    const first = await login(password);
    const signedIn = await sendCode(codeFor(OLD_SECRET), cookieOf(first) as string);
    expect(signedIn.statusCode).toBe(200);
    advance(30 * 1000);

    const confirmed = await confirmTotp(codeFor(secret));
    expect(confirmed.statusCode).toBe(204);

    // After it, the old authenticator is refused and the new one is accepted.
    advance(30 * 1000);
    const again = await login(password);
    const refused = await sendCode(codeFor(OLD_SECRET), cookieOf(again) as string);
    expect(refused.statusCode).toBe(400);
    expect(errorOf(refused).code).toBe('INVALID_CODE');
    const accepted = await sendCode(codeFor(secret), cookieOf(again) as string);
    expect(accepted.statusCode).toBe(200);
  });

  it('ends the other sessions on confirmation, keeps the current one, and records it', async () => {
    const other = await openSession(anaId, FIREFOX_MAC);
    const { secret } = ReconfigureTotpResponse.parse((await startTotp()).json());
    // Still valid while the new one waits for its code.
    expect(await stateOf(other)).toMatchObject({ state: 'active' });

    await confirmTotp(codeFor(secret));

    expect(await stateOf(other)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(await stateOf(current)).toMatchObject({ state: 'active' });
    expect(
      sessionRows().find((row) => row.id !== currentId && row.user_id === anaId)?.revoked_reason,
    ).toBe('totp_changed');
    expect(activityRows()).toEqual([
      {
        actor_user_id: anaId,
        action: 'auth.totp_changed',
        details: { sessionsEnded: 1 },
        ip: expect.any(String) as string,
      },
    ]);
    expect(JSON.stringify(activityRows()) + logs.text()).not.toContain(secret);
  });

  it('asks for the password to start, and a wrong one starts nothing', async () => {
    const response = await startTotp(`${password}x`);

    expect(response.statusCode).toBe(403);
    expect(errorOf(response).code).toBe('INVALID_PASSWORD');
    expect(userRow().totp_pending_secret).toBeNull();
    expect((await post('/api/account/totp', {})).statusCode).toBe(400);
  });

  it('starting again replaces the secret that was waiting', async () => {
    const first = ReconfigureTotpResponse.parse((await startTotp()).json());
    const second = ReconfigureTotpResponse.parse((await startTotp()).json());

    expect(second.secret).not.toBe(first.secret);
    advance(30 * 1000);
    const lost = await confirmTotp(codeFor(first.secret));
    expect(lost.statusCode).toBe(400);
    expect(errorOf(lost).code).toBe('INVALID_CODE');
    advance(30 * 1000);
    expect((await confirmTotp(codeFor(second.secret))).statusCode).toBe(204);
  });

  it('a wrong code is an INVALID_CODE, counts as a failed attempt and keeps the old secret', async () => {
    const { secret } = ReconfigureTotpResponse.parse((await startTotp()).json());
    const wrong = codeFor(secret, 5);

    const response = await confirmTotp(wrong);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('INVALID_CODE');
    expect(userRow().failed_attempts).toBe(1);
    expect(activityRows()).toMatchObject([
      { action: 'auth.login_failed', actor_user_id: anaId, details: { reason: 'code' } },
    ]);
    const first = await login(password);
    expect((await sendCode(codeFor(OLD_SECRET), cookieOf(first) as string)).statusCode).toBe(200);
  });

  it('five wrong codes lock the account, and the open session stays', async () => {
    await startTotp();
    for (let attempt = 1; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
      expect((await confirmTotp('000000')).statusCode).toBe(400);
    }

    const fifth = await confirmTotp('000000');

    expect(fifth.statusCode).toBe(423);
    expect(errorOf(fifth).code).toBe('ACCOUNT_LOCKED');
    expect(await stateOf(current)).toMatchObject({ state: 'active' });
    expect((await login(password)).statusCode).toBe(423);
  });

  it('a new secret that waited more than 30 minutes is gone, and the old one still works', async () => {
    const { secret } = ReconfigureTotpResponse.parse((await startTotp()).json());
    advance(PENDING_TOTP_TTL_MS + 1);

    const response = await confirmTotp(codeFor(secret));

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('CONFLICT');
    const first = await login(password);
    expect((await sendCode(codeFor(OLD_SECRET), cookieOf(first) as string)).statusCode).toBe(200);
    expect(activityRows()).toEqual([expect.objectContaining({ action: 'auth.login' })]);
  });

  it('confirming with nothing started is a CONFLICT and changes nothing', async () => {
    const response = await confirmTotp('123456');

    expect(response.statusCode).toBe(409);
    expect(userRow().failed_attempts).toBe(0);
    expect(activityRows()).toEqual([]);
  });
});

describe('GET /api/account/sessions', () => {
  it('lists the active and valid sessions of the person, the current one marked, with no IP', async () => {
    // Not listed: one that expired (30 days without use), one that was ended, a session of
    // another person and a login that is not finished.
    await openSession(anaId, SAFARI_IPHONE);
    advance(30 * DAY + MINUTE);
    await openSession(anaId, SAFARI_IPHONE);
    await fixture.sessions.revoke(Math.max(...sessionRows().map((row) => row.id)), 'logout');
    await openSession(fixture.addUser('bob'), SAFARI_IPHONE);
    await fixture.signIn(anaId, 'totp_required');
    advance(MINUTE);
    await openSession(anaId, FIREFOX_MAC);
    advance(MINUTE);
    // The current session is the newest one in use.
    const now = await openSession(anaId, CHROME_WINDOWS);

    const response = await get('/api/account/sessions', now);

    expect(response.statusCode).toBe(200);
    const { sessions } = SessionsResponse.parse(response.json());
    expect(sessions.map(({ browser, os, current: mine }) => [browser, os, mine])).toEqual([
      ['Chrome', 'Windows', true],
      ['Firefox', 'macOS', false],
    ]);
    expect(response.body).not.toContain('203.0.113.50');
    expect(response.body).not.toMatch(/token|ip"/i);
    for (const session of sessions) {
      expect(Object.keys(session).sort()).toEqual([
        'browser',
        'createdAt',
        'current',
        'id',
        'lastUsedAt',
        'os',
      ]);
    }
  });

  it('shows the dates in ISO UTC and the most recently used first', async () => {
    await openSession(anaId, FIREFOX_MAC);
    advance(2 * MINUTE);

    const { sessions } = SessionsResponse.parse((await get('/api/account/sessions')).json());

    expect(sessions).toHaveLength(2);
    expect(Date.parse(sessions[0]?.lastUsedAt ?? '')).toBeGreaterThanOrEqual(
      Date.parse(sessions[1]?.lastUsedAt ?? ''),
    );
    for (const { createdAt } of sessions) expect(createdAt).toMatch(/Z$/);
  });

  it('needs a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/account/sessions' });

    expect(response.statusCode).toBe(401);
  });
});

describe('POST /api/account/sessions/revoke-others', () => {
  it('ends the other sessions, keeps the current one and records how many', async () => {
    const one = await openSession(anaId, FIREFOX_MAC);
    const two = await openSession(anaId, SAFARI_IPHONE);
    const bob = await fixture.signIn(fixture.addUser('bob'));

    const response = await post('/api/account/sessions/revoke-others');

    expect(response.statusCode).toBe(200);
    expect(RevokeOthersResponse.parse(response.json())).toEqual({ revoked: 2 });
    expect(await stateOf(current)).toMatchObject({ state: 'active' });
    expect(await stateOf(one)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(await stateOf(two)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(await stateOf(bob)).toMatchObject({ state: 'active' });
    expect(
      sessionRows()
        .filter((row) => row.revoked_at !== null)
        .map((row) => row.revoked_reason),
    ).toEqual(['revoked_by_user', 'revoked_by_user']);
    expect(activityRows()).toEqual([
      {
        actor_user_id: anaId,
        action: 'auth.sessions_revoked',
        details: { count: 2 },
        ip: expect.any(String) as string,
      },
    ]);
  });

  it('with no other session answers 0 and records nothing', async () => {
    const response = await post('/api/account/sessions/revoke-others');

    expect(RevokeOthersResponse.parse(response.json())).toEqual({ revoked: 0 });
    expect(activityRows()).toEqual([]);
    expect(await stateOf(current)).toMatchObject({ state: 'active' });
  });

  it('does not touch the password or the 2FA', async () => {
    await openSession(anaId, FIREFOX_MAC);
    const before = userRow();

    await post('/api/account/sessions/revoke-others');

    expect(userRow()).toEqual(before);
  });

  it('refuses a request that does not come from the panel (CSRF)', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/account/sessions/revoke-others',
      headers: { cookie: current },
    });

    expect(response.statusCode).toBe(403);
  });
});
