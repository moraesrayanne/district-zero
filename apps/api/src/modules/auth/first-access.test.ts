import { randomBytes } from 'node:crypto';
import {
  ErrorResponse,
  FirstAccessTotpResponse,
  LoginResponse,
  SessionState,
  type ErrorCode,
} from '@dz/shared';
import { type FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import { MAX_FAILED_ATTEMPTS } from './lockout';
import {
  createAuth,
  createAuthRoutes,
  createFirstAccess,
  createLogin,
  createSessions,
} from './index';
import { createUserRepository } from './repository';
import { PENDING_TOTP_TTL_MS } from './service';
import { SESSION_TTL_MS } from './sessions';
import { base32Decode, generateTotp, timeStep } from './totp';

const MINUTE = 60 * 1000;
const KEY = Buffer.alloc(32, 5).toString('base64');

const hasher = createPasswordHasher({ params: { memory: 64, passes: 1, parallelism: 1 } });

// Generated, never written down: the values only exist while the suite runs.
const randomText = () => randomBytes(12).toString('base64url');
let temporaryPassword: string;
let newPassword: string;

// Stands for every route that declares nothing: it needs an active session.
const accountRoutes: FastifyPluginAsyncZod = (instance) => {
  instance.get('/api/account/sessions', () => ({ sessions: [] }));
  return Promise.resolve();
};

let fixture: SecurityFixture;
let logs: ReturnType<typeof createCapturedLogger>;
let app: ReturnType<typeof buildApp>;
let anaId: number;

// The rate limiter counts with Date.now(), so the system date follows the fake clock.
function advance(milliseconds: number) {
  fixture.clock.advance(milliseconds);
  vi.setSystemTime(fixture.clock.now());
}

beforeEach(async () => {
  fixture = createSecurityFixture();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(fixture.clock.now());
  logs = createCapturedLogger({ env: 'test', logLevel: 'trace' });
  const { db } = fixture.database;
  temporaryPassword = randomText();
  newPassword = `${randomText()}${randomText()}`;

  // What the CLI makes: a temporary password, no 2FA.
  const user = await createUserRepository(db).create({
    username: 'ana',
    passwordHash: await hasher.hash(temporaryPassword),
    mustChangePassword: true,
    temporaryPasswordExpiresAt: new Date(fixture.clock.now().getTime() + 72 * 60 * MINUTE),
    now: fixture.clock.now(),
  });
  anaId = user.id;

  const sessions = createSessions(db, { clock: fixture.clock });
  const activity = createActivity(db, {
    clock: fixture.clock,
    events: new EventBus(),
    logger: logs.logger,
  });
  const auth = createAuth(db, {
    clock: fixture.clock,
    activity,
    hasher,
    cipher: createSecretCipher(KEY),
  });
  const login = createLogin(db, {
    auth,
    sessions,
    hasher,
    clock: fixture.clock,
    activity,
    logger: logs.logger,
  });
  const firstAccess = createFirstAccess(db, {
    auth,
    sessions,
    hasher,
    clock: fixture.clock,
    activity,
  });
  app = buildApp({
    logger: logs.logger,
    routes: [createAuthRoutes({ sessions, login, firstAccess, activity }), accountRoutes],
    protection: fixture.protection,
  });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  fixture.cleanup();
  vi.useRealTimers();
});

type Reply = Awaited<ReturnType<typeof app.inject>>;

const post = (url: string, payload: unknown, cookie?: string) =>
  app.inject({
    method: 'POST',
    url,
    headers: fixture.browserHeaders(cookie),
    payload: payload as Record<string, unknown>,
  });
const login = (secret: string, cookie?: string) =>
  post('/api/auth/login', { username: 'ana', password: secret }, cookie);
const changePassword = (password: string, cookie?: string) =>
  post('/api/auth/first-access/password', { newPassword: password }, cookie);
const startTotp = (cookie?: string) => post('/api/auth/first-access/totp', undefined, cookie);
const confirm = (code: string, cookie?: string) =>
  post('/api/auth/first-access/totp/confirm', { code }, cookie);
const sessionOf = (cookie?: string) =>
  app.inject({
    method: 'GET',
    url: '/api/auth/session',
    headers: cookie === undefined ? {} : { cookie },
  });

const errorOf = (response: Reply) => ErrorResponse.parse(response.json());
const failureOf = (response: Reply) => [response.statusCode, errorOf(response).code] as const;
const cookieOf = (response: Reply) => {
  const found = response.cookies.find((cookie) => cookie.name === '__Host-dz_session');
  return found && found.value !== '' ? `__Host-dz_session=${found.value}` : undefined;
};
const stateOf = async (cookie?: string) => SessionState.parse((await sessionOf(cookie)).json());

// The code an authenticator app would show for the secret the API handed out.
const codeFor = (secret: string, offset = 0) =>
  generateTotp(base32Decode(secret), timeStep(fixture.clock.now()) + offset);
const wrongCodeFor = (secret: string) => {
  const code = codeFor(secret, 5);
  return code === codeFor(secret) ? codeFor(secret, 6) : code;
};

const userRow = () =>
  fixture.database.client.prepare('SELECT * FROM users WHERE id = ?').get(anaId) as Record<
    string,
    unknown
  >;
const activityRows = () =>
  (
    fixture.database.client
      .prepare('SELECT actor_user_id, action, details, ip FROM activity ORDER BY id')
      .all() as { actor_user_id: number | null; action: string; details: string; ip: string }[]
  ).map((row) => ({ ...row, details: JSON.parse(row.details) as Record<string, unknown> }));

// Signs in with the temporary password and returns the cookie of the first-access session.
async function startFirstAccess() {
  const response = await login(temporaryPassword);
  expect(LoginResponse.parse(response.json())).toEqual({ next: 'first_access' });
  return cookieOf(response);
}

describe('the whole first access', () => {
  it('goes from the temporary password to an active session with the 2FA registered', async () => {
    const first = await startFirstAccess();
    expect(await stateOf(first)).toEqual({ state: 'first_access', step: 'password' });

    const passwordStep = await changePassword(newPassword, first);
    expect(passwordStep.statusCode).toBe(200);
    expect(SessionState.parse(passwordStep.json())).toEqual({
      state: 'first_access',
      step: 'totp',
    });
    expect(await stateOf(first)).toEqual({ state: 'first_access', step: 'totp' });

    const enrollmentStep = await startTotp(first);
    expect(enrollmentStep.statusCode).toBe(200);
    expect(enrollmentStep.headers['cache-control']).toBe('no-store');
    const { otpauthUri, secret } = FirstAccessTotpResponse.parse(enrollmentStep.json());
    expect(otpauthUri).toContain(`secret=${secret}`);

    const confirmed = await confirm(codeFor(secret), first);
    expect(confirmed.statusCode).toBe(200);
    expect(SessionState.parse(confirmed.json())).toEqual({
      state: 'active',
      user: { id: anaId, username: 'ana', role: 'admin' },
    });

    // The token is new, the old one is worth nothing, and the new one opens the rest of the API.
    const active = cookieOf(confirmed);
    expect(active).toBeDefined();
    expect(active).not.toBe(first);
    expect(await stateOf(first)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(await stateOf(active)).toEqual({
      state: 'active',
      user: { id: anaId, username: 'ana', role: 'admin' },
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/account/sessions',
          headers: { cookie: active! },
        })
      ).statusCode,
    ).toBe(200);

    expect(userRow()).toMatchObject({
      must_change_password: 0,
      temporary_password_expires_at: null,
      totp_pending_secret: null,
      totp_pending_expires_at: null,
      failed_attempts: 0,
      totp_last_step: timeStep(fixture.clock.now()),
      password_changed_at: fixture.clock.now().getTime(),
    });
    expect(userRow().totp_secret).toEqual(expect.stringMatching(/^v1\./));
  });

  it('lets the new password and the code log in afterwards, and not the temporary password', async () => {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);
    const { secret } = FirstAccessTotpResponse.parse((await startTotp(first)).json());
    await confirm(codeFor(secret), first);

    const old = await login(temporaryPassword);
    expect(failureOf(old)).toEqual([400, 'INVALID_CREDENTIALS']);

    const next = await login(newPassword);
    expect(LoginResponse.parse(next.json())).toEqual({ next: 'totp' });
  });

  it('records the completion in the activity, with the IP, and nothing secret', async () => {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);
    const { secret, otpauthUri } = FirstAccessTotpResponse.parse((await startTotp(first)).json());
    const code = codeFor(secret);
    await confirm(code, first);

    expect(activityRows()).toEqual([
      {
        actor_user_id: anaId,
        action: 'auth.first_access_completed',
        details: {},
        ip: expect.any(String) as string,
      },
    ]);

    const everything = [
      JSON.stringify(activityRows()),
      logs.text(),
      JSON.stringify(fixture.database.client.prepare('SELECT * FROM sessions').all()),
    ].join('\n');
    for (const value of [newPassword, temporaryPassword, secret, otpauthUri, code]) {
      expect(everything).not.toContain(value);
    }
  });

  it('never gives the secret back once it is confirmed', async () => {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);
    const { secret } = FirstAccessTotpResponse.parse((await startTotp(first)).json());
    const confirmed = await confirm(codeFor(secret), first);
    const active = cookieOf(confirmed);

    const answers = [
      confirmed,
      await sessionOf(active),
      await startTotp(active),
      await startTotp(first),
      await confirm(codeFor(secret), active),
      await changePassword(newPassword, active),
    ];

    for (const answer of answers) expect(answer.body).not.toContain(secret);
  });
});

describe('POST /api/auth/first-access/password', () => {
  it('refuses a new password equal to the temporary one', async () => {
    const first = await startFirstAccess();

    const response = await changePassword(temporaryPassword, first);

    expect(failureOf(response)).toEqual([400, 'PASSWORD_REUSED']);
    expect(await stateOf(first)).toEqual({ state: 'first_access', step: 'password' });
    expect(userRow().must_change_password).toBe(1);
  });

  it('refuses a password that is too short, or a body that is not the contract', async () => {
    const first = await startFirstAccess();

    for (const payload of [
      { newPassword: 'a'.repeat(11) },
      { newPassword: 'a'.repeat(129) },
      {},
      { newPassword, extra: 1 },
    ]) {
      const response = await post('/api/auth/first-access/password', payload, first);
      expect(failureOf(response)).toEqual([400, 'VALIDATION_ERROR']);
    }
    expect(userRow().must_change_password).toBe(1);
  });

  it('stores an argon2id hash and drops the validity of the temporary password', async () => {
    const first = await startFirstAccess();
    advance(5 * MINUTE);

    await changePassword(newPassword, first);

    expect(userRow().password_hash).toMatch(/^\$argon2id\$/);
    expect(await hasher.verify(userRow().password_hash as string, newPassword)).toBe(true);
    expect(userRow().temporary_password_expires_at).toBeNull();
    expect(userRow().password_changed_at).toBe(fixture.clock.now().getTime());
  });

  it('refuses when the temporary password ran out while the session was open', async () => {
    fixture.database.client
      .prepare('UPDATE users SET temporary_password_expires_at = ? WHERE id = ?')
      .run(fixture.clock.now().getTime() + 10 * MINUTE, anaId);
    const first = await startFirstAccess();
    advance(11 * MINUTE);

    const response = await changePassword(newPassword, first);

    expect(failureOf(response)).toEqual([400, 'TEMPORARY_PASSWORD_EXPIRED']);
    expect(await stateOf(first)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(userRow().must_change_password).toBe(1);
  });

  it('lets only one of two requests with the same temporary password through', async () => {
    const first = await startFirstAccess();

    const [one, two] = await Promise.all([
      changePassword(newPassword, first),
      changePassword(`${newPassword}-other`, first),
    ]);

    expect([one.statusCode, two.statusCode].sort()).toEqual([200, 409]);
    expect(await stateOf(first)).toEqual({ state: 'first_access', step: 'totp' });
  });
});

describe('POST /api/auth/first-access/totp', () => {
  it('gives the same secret on a second call, and a new one after 30 minutes', async () => {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);

    const one = FirstAccessTotpResponse.parse((await startTotp(first)).json());
    advance(10 * MINUTE);
    const two = FirstAccessTotpResponse.parse((await startTotp(first)).json());
    expect(two).toEqual(one);

    // The session is gone by then, so the person signs in again, with the new password.
    advance(PENDING_TOTP_TTL_MS);
    const again = cookieOf(await login(newPassword));
    const three = FirstAccessTotpResponse.parse((await startTotp(again)).json());
    expect(three.secret).not.toBe(one.secret);
  });

  it('keeps the secret encrypted in the database', async () => {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);

    const { secret } = FirstAccessTotpResponse.parse((await startTotp(first)).json());

    expect(userRow().totp_pending_secret).toEqual(expect.stringMatching(/^v1\./));
    expect(String(userRow().totp_pending_secret)).not.toContain(secret);
    expect(userRow().totp_pending_expires_at).toBe(
      fixture.clock.now().getTime() + PENDING_TOTP_TTL_MS,
    );
    expect(userRow().totp_secret).toBeNull();
  });
});

describe('POST /api/auth/first-access/totp/confirm', () => {
  async function toTotpStep() {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);
    const { secret } = FirstAccessTotpResponse.parse((await startTotp(first)).json());
    return { first, secret };
  }

  it('refuses a wrong code and keeps the secret waiting', async () => {
    const { first, secret } = await toTotpStep();

    const response = await confirm(wrongCodeFor(secret), first);

    expect(failureOf(response)).toEqual([400, 'INVALID_CODE']);
    expect(userRow().failed_attempts).toBe(1);
    expect(userRow().totp_secret).toBeNull();
    expect(userRow().totp_pending_secret).not.toBeNull();
    expect(await stateOf(first)).toEqual({ state: 'first_access', step: 'totp' });
    expect(activityRows().map(({ action, details }) => [action, details])).toEqual([
      ['auth.login_failed', { reason: 'code' }],
    ]);

    // The right code still works afterwards, and zeroes the counter.
    expect((await confirm(codeFor(secret), first)).statusCode).toBe(200);
    expect(userRow().failed_attempts).toBe(0);
  });

  it('locks the account after five wrong codes and ends the session', async () => {
    const { first, secret } = await toTotpStep();

    const answers: Reply[] = [];
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt++) {
      answers.push(await confirm(wrongCodeFor(secret), first));
    }

    expect(answers.slice(0, -1).map((answer) => errorOf(answer).code)).toEqual(
      Array<ErrorCode>(MAX_FAILED_ATTEMPTS - 1).fill('INVALID_CODE'),
    );
    const last = answers.at(-1)!;
    expect(failureOf(last)).toEqual([423, 'ACCOUNT_LOCKED']);
    expect(last.json<{ details: { lockedUntil: string } }>().details.lockedUntil).toEqual(
      expect.any(String),
    );
    expect(await stateOf(first)).toEqual({ state: 'anonymous', reason: 'expired' });
    expect(
      activityRows()
        .map(({ action }) => action)
        .slice(-2),
    ).toEqual(['auth.login_failed', 'auth.locked']);
  });

  it('answers CONFLICT when there is no pending secret, or it expired', async () => {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);

    const none = await confirm('123456', first);
    expect(failureOf(none)).toEqual([409, 'CONFLICT']);
    expect(none.json<{ details: unknown }>().details).toEqual({ step: 'totp' });

    const { secret } = FirstAccessTotpResponse.parse((await startTotp(first)).json());
    fixture.database.client
      .prepare('UPDATE users SET totp_pending_expires_at = ? WHERE id = ?')
      .run(fixture.clock.now().getTime() - 1, anaId);

    const expired = await confirm(codeFor(secret), first);
    expect(failureOf(expired)).toEqual([409, 'CONFLICT']);
    expect(userRow().totp_secret).toBeNull();
  });

  it('refuses a body that is not six digits', async () => {
    const { first } = await toTotpStep();

    for (const payload of [{ code: '12345' }, { code: 'abcdef' }, {}, { code: '123456', x: 1 }]) {
      const response = await post('/api/auth/first-access/totp/confirm', payload, first);
      expect(failureOf(response)).toEqual([400, 'VALIDATION_ERROR']);
    }
  });
});

describe('resuming and the order of the steps', () => {
  it('sends a person who stopped after the password back to the totp step', async () => {
    const first = await startFirstAccess();
    await changePassword(newPassword, first);

    // The browser was closed: the next login is with the new password.
    const response = await login(newPassword);

    expect(LoginResponse.parse(response.json())).toEqual({ next: 'first_access' });
    expect(await stateOf(cookieOf(response))).toEqual({ state: 'first_access', step: 'totp' });
    expect((await startTotp(cookieOf(response))).statusCode).toBe(200);
  });

  it('answers CONFLICT with the right step when the step is out of order', async () => {
    const first = await startFirstAccess();

    for (const request of [startTotp(first), confirm('123456', first)]) {
      const response = await request;
      expect(failureOf(response)).toEqual([409, 'CONFLICT']);
      expect(response.json<{ details: unknown }>().details).toEqual({ step: 'password' });
    }

    await changePassword(newPassword, first);
    const again = await changePassword(`${newPassword}x`, first);
    expect(failureOf(again)).toEqual([409, 'CONFLICT']);
    expect(again.json<{ details: unknown }>().details).toEqual({ step: 'totp' });
  });

  it('ends with the session that lasts 30 minutes', async () => {
    const first = await startFirstAccess();
    advance(SESSION_TTL_MS.first_access);

    const response = await changePassword(newPassword, first);

    expect(failureOf(response)).toEqual([401, 'SESSION_EXPIRED']);
  });
});

describe('who may reach the first access', () => {
  it('keeps a first-access session out of the routes of an active one', async () => {
    const first = await startFirstAccess();

    const response = await app.inject({
      method: 'GET',
      url: '/api/account/sessions',
      headers: { cookie: first! },
    });

    expect(failureOf(response)).toEqual([403, 'FIRST_ACCESS_REQUIRED']);
  });

  it('refuses the three routes to an active session, a code session and nobody', async () => {
    const active = await fixture.signIn(anaId, 'active');
    const code = await fixture.signIn(anaId, 'totp_required');

    for (const cookie of [active, code, undefined]) {
      for (const response of [
        await changePassword(newPassword, cookie),
        await startTotp(cookie),
        await confirm('123456', cookie),
      ]) {
        expect(failureOf(response)).toEqual([401, 'UNAUTHORIZED']);
      }
    }
    expect(userRow().must_change_password).toBe(1);
  });

  it('refuses a request that does not come from the panel', async () => {
    const first = await startFirstAccess();

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/first-access/password',
      headers: { cookie: first! },
      payload: { newPassword },
    });

    expect(failureOf(response)).toEqual([403, 'CSRF_REJECTED']);
  });

  it('limits the attempts per IP', async () => {
    const first = await startFirstAccess();

    const answers: Reply[] = [];
    for (let attempt = 0; attempt < 12; attempt++) answers.push(await startTotp(first));

    expect(answers.at(-1)?.statusCode).toBe(429);
  });
});
