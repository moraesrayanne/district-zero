import { randomBytes } from 'node:crypto';
import { ErrorResponse, LoginResponse, SessionState } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, TEST_ORIGIN, type SecurityFixture } from '../../app/test-support';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { openDatabase, type Database, type Db } from '../../platform/db';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from './login-service';
import {
  createAuth,
  createAuthRoutes,
  createFirstAccess,
  createLogin,
  createSessions,
} from './index';
import { createUserRepository } from './repository';
import { base32Encode, generateTotp, timeStep } from './totp';

const MINUTE = 60 * 1000;
const KEY = Buffer.alloc(32, 5).toString('base64');
const TOTP_BYTES = Buffer.from(Array.from({ length: 20 }, (_, i) => (i * 7 + 3) % 256));

// Cheap parameters keep the suite fast; what matters is that the hash of a user made with
// other parameters is recognised as old.
const hasher = createPasswordHasher({ params: { memory: 64, passes: 1, parallelism: 1 } });
const oldHasher = createPasswordHasher({ params: { memory: 32, passes: 1, parallelism: 1 } });

// Generated, never written down: the values only exist while the suite runs.
const randomText = () => randomBytes(12).toString('base64url');
let password: string;
let temporaryPassword: string;

let fixture: SecurityFixture;
let logs: ReturnType<typeof createCapturedLogger>;
let db: Db;
let reopened: Database | undefined;
let app: ReturnType<typeof buildApp>;
let anaId: number;

// A new process over the same database file: nothing is kept in memory from the one before.
function startApp(database: Db) {
  const sessions = createSessions(database, { clock: fixture.clock });
  const activity = createActivity(database, {
    clock: fixture.clock,
    events: new EventBus(),
    logger: logs.logger,
  });
  const auth = createAuth(database, {
    clock: fixture.clock,
    activity,
    hasher,
    cipher: createSecretCipher(KEY),
  });
  const login = createLogin(database, {
    auth,
    sessions,
    hasher,
    clock: fixture.clock,
    activity,
    logger: logs.logger,
  });
  const firstAccess = createFirstAccess(database, {
    auth,
    sessions,
    hasher,
    clock: fixture.clock,
    activity,
  });
  return buildApp({
    logger: logs.logger,
    routes: [createAuthRoutes({ sessions, login, firstAccess, activity })],
    protection: { sessions, publicOrigin: TEST_ORIGIN },
  });
}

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
  db = fixture.database.db;
  password = randomText();
  temporaryPassword = randomText();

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
    .run(createSecretCipher(KEY).encrypt(base32Encode(TOTP_BYTES)), anaId);

  app = startApp(db);
  await app.ready();
});

afterEach(async () => {
  await app.close();
  reopened?.close();
  reopened = undefined;
  fixture.cleanup();
  vi.useRealTimers();
});

const validCode = (offset = 0) => generateTotp(TOTP_BYTES, timeStep(fixture.clock.now()) + offset);
const wrongCode = () => {
  const code = validCode(5);
  return code === validCode() ? validCode(6) : code;
};

type Reply = Awaited<ReturnType<typeof app.inject>>;

const login = (username: string, secret: string, cookie?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: fixture.browserHeaders(cookie),
    payload: { username, password: secret },
  });
const sendCode = (code: string, cookie?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/totp',
    headers: fixture.browserHeaders(cookie),
    payload: { code },
  });
const sessionOf = (cookie?: string) =>
  app.inject({
    method: 'GET',
    url: '/api/auth/session',
    headers: cookie === undefined ? {} : { cookie },
  });

const errorOf = (response: Reply) => ErrorResponse.parse(response.json());
const cookieOf = (response: Reply) => {
  const found = response.cookies.find((cookie) => cookie.name === '__Host-dz_session');
  return found && found.value !== '' ? `__Host-dz_session=${found.value}` : undefined;
};
const userRow = () =>
  fixture.database.client
    .prepare('SELECT failed_attempts, locked_until, password_hash FROM users WHERE id = ?')
    .get(anaId) as { failed_attempts: number; locked_until: number | null; password_hash: string };
const activityRows = () =>
  (
    fixture.database.client
      .prepare('SELECT actor_user_id, action, details, ip FROM activity ORDER BY id')
      .all() as { actor_user_id: number | null; action: string; details: string; ip: string }[]
  ).map((row) => ({ ...row, details: JSON.parse(row.details) as Record<string, unknown> }));

// The password step of ana, then the code step: the cookie of the active session.
async function signIn() {
  const first = await login('ana', password);
  const second = await sendCode(validCode(), cookieOf(first));
  return { first, second, cookie: cookieOf(second) };
}

describe('POST /api/auth/login and POST /api/auth/totp', () => {
  it('asks for the code after the password, and opens an active session after the code', async () => {
    const first = await login('ana', password);

    expect(first.statusCode).toBe(200);
    expect(LoginResponse.parse(first.json())).toEqual({ next: 'totp' });
    expect(SessionState.parse((await sessionOf(cookieOf(first))).json())).toEqual({
      state: 'totp_required',
    });

    const second = await sendCode(validCode(), cookieOf(first));

    expect(second.statusCode).toBe(200);
    expect(SessionState.parse(second.json())).toEqual({
      state: 'active',
      user: { id: anaId, username: 'ana', role: 'admin' },
    });
    expect(cookieOf(second)).toBeDefined();
    expect(cookieOf(second)).not.toBe(cookieOf(first));
    expect(SessionState.parse((await sessionOf(cookieOf(second))).json()).state).toBe('active');
    // The token of the password step is worth nothing now.
    expect(SessionState.parse((await sessionOf(cookieOf(first))).json())).toEqual({
      state: 'anonymous',
      reason: 'expired',
    });
  });

  it('sets a cookie that JavaScript cannot read and only HTTPS sends', async () => {
    const first = await login('ana', password);

    const header = String(first.headers['set-cookie']);
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/Secure/);
    expect(header).toMatch(/SameSite=Strict/);
  });

  it('accepts the name in any case', async () => {
    expect((await login('ANA', password)).statusCode).toBe(200);
  });

  it('sends a user that must change the password to the first access', async () => {
    fixture.database.client
      .prepare(
        `UPDATE users SET must_change_password = 1, password_hash = ?,
           temporary_password_expires_at = ? WHERE id = ?`,
      )
      .run(
        await hasher.hash(temporaryPassword),
        fixture.clock.now().getTime() + 60 * MINUTE,
        anaId,
      );

    const response = await login('ana', temporaryPassword);

    expect(LoginResponse.parse(response.json())).toEqual({ next: 'first_access' });
    expect(SessionState.parse((await sessionOf(cookieOf(response))).json())).toEqual({
      state: 'first_access',
      step: 'password',
    });
  });

  it('sends a user with no 2FA yet to the first access, even with the password already changed', async () => {
    fixture.database.client.prepare('UPDATE users SET totp_secret = NULL WHERE id = ?').run(anaId);

    const response = await login('ana', password);

    expect(LoginResponse.parse(response.json())).toEqual({ next: 'first_access' });
    expect(SessionState.parse((await sessionOf(cookieOf(response))).json())).toEqual({
      state: 'first_access',
      step: 'totp',
    });
  });

  it('refuses an expired temporary password, without counting a failure', async () => {
    fixture.database.client
      .prepare(
        `UPDATE users SET must_change_password = 1, password_hash = ?,
           temporary_password_expires_at = ? WHERE id = ?`,
      )
      .run(await hasher.hash(temporaryPassword), fixture.clock.now().getTime() - MINUTE, anaId);

    const response = await login('ana', temporaryPassword);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('TEMPORARY_PASSWORD_EXPIRED');
    expect(cookieOf(response)).toBeUndefined();
    expect(userRow().failed_attempts).toBe(0);
  });

  it('ends the session the browser already had when a new login completes', async () => {
    const earlier = cookieOf(await login('ana', password));

    const response = await login('ana', password, earlier);

    expect(SessionState.parse((await sessionOf(earlier)).json())).toEqual({
      state: 'anonymous',
      reason: 'expired',
    });
    expect(cookieOf(response)).toBeDefined();
  });

  it('refuses a code that was already used', async () => {
    const code = validCode();
    expect((await sendCode(code, cookieOf(await login('ana', password)))).statusCode).toBe(200);

    const again = await sendCode(code, cookieOf(await login('ana', password)));

    expect([again.statusCode, errorOf(again).code]).toEqual([400, 'INVALID_CODE']);
    expect(userRow().failed_attempts).toBe(1);
  });

  it('answers 401 at the code step without a session in the code stage', async () => {
    const active = (await signIn()).cookie;
    const firstAccess = await fixture.signIn(anaId, 'first_access');

    for (const cookie of [undefined, active, firstAccess]) {
      const response = await sendCode(validCode(), cookie);
      expect([response.statusCode, errorOf(response).code]).toEqual([401, 'UNAUTHORIZED']);
    }
  });

  it('rejects a body that does not match the contract', async () => {
    const send = (payload: unknown) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: fixture.browserHeaders(),
        payload: payload as Record<string, unknown>,
      });

    for (const payload of [{}, { username: 'ana' }, { username: 'ana', password, extra: 1 }]) {
      const response = await send(payload);
      expect([response.statusCode, errorOf(response).code]).toEqual([400, 'VALIDATION_ERROR']);
    }
  });
});

describe('wrong credentials', () => {
  it('answers a wrong password and an unknown name in the same way', async () => {
    const wrong = await login('ana', randomText());
    const unknown = await login('nobody', randomText());

    expect([wrong.statusCode, unknown.statusCode]).toEqual([400, 400]);
    expect(wrong.json()).toEqual(unknown.json());
    expect(errorOf(wrong).code).toBe('INVALID_CREDENTIALS');
    expect(cookieOf(wrong)).toBeUndefined();
    expect(cookieOf(unknown)).toBeUndefined();
  });

  it('leaves an unknown name out of the activity and out of the log', async () => {
    const typed = `${randomText()}.x`;
    const secret = randomText();

    await login(typed.toLowerCase(), secret);

    expect(activityRows()).toEqual([]);
    expect(logs.text()).toContain('login attempt for an unknown user');
    expect(logs.text()).not.toContain(typed.toLowerCase());
    expect(logs.text()).not.toContain(secret);
  });

  it('counts a wrong password against the account and records it with the IP', async () => {
    const secret = randomText();

    await login('ana', secret);

    expect(userRow().failed_attempts).toBe(1);
    expect(activityRows()).toEqual([
      {
        actor_user_id: anaId,
        action: 'auth.login_failed',
        details: { reason: 'password' },
        ip: expect.any(String) as string,
      },
    ]);
    expect(JSON.stringify(activityRows())).not.toContain(secret);
    expect(logs.text()).not.toContain(secret);
  });

  it('counts a wrong code as a failure of the code', async () => {
    const cookie = cookieOf(await login('ana', password));
    const code = wrongCode();

    const response = await sendCode(code, cookie);

    expect([response.statusCode, errorOf(response).code]).toEqual([400, 'INVALID_CODE']);
    expect(userRow().failed_attempts).toBe(1);
    expect(activityRows().map(({ action, details }) => [action, details])).toEqual([
      ['auth.login_failed', { reason: 'code' }],
    ]);
    expect(JSON.stringify(activityRows())).not.toContain(code);
    // Still waiting for the code.
    expect(SessionState.parse((await sessionOf(cookie)).json()).state).toBe('totp_required');
  });

  it('never puts the IP in an answer', async () => {
    const response = await login('ana', randomText());

    expect(response.body).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
  });

  it('does not touch the stored hash when the password is wrong', async () => {
    const before = userRow().password_hash;

    await login('ana', randomText());

    expect(userRow().password_hash).toBe(before);
  });
});

describe('the lock', () => {
  // Four wrong passwords, then the right password and a wrong code: five failures in a row.
  async function lockAna() {
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) await login('ana', randomText());
    const cookie = cookieOf(await login('ana', password));
    const last = await sendCode(wrongCode(), cookie);
    return { cookie, last };
  }

  it('locks the account for 15 minutes after 5 failures in a row, passwords and codes together', async () => {
    const { cookie, last } = await lockAna();

    const lockedUntil = new Date(fixture.clock.now().getTime() + LOCKOUT_MS).toISOString();
    expect([last.statusCode, errorOf(last).code, errorOf(last).details]).toEqual([
      423,
      'ACCOUNT_LOCKED',
      { lockedUntil },
    ]);
    expect(userRow()).toMatchObject({ failed_attempts: 0 });
    expect(userRow().locked_until).toBe(Date.parse(lockedUntil));
    // The session of the code step ends with the lock, and the cookie goes away.
    expect(String(last.headers['set-cookie'])).toMatch(/^__Host-dz_session=;.*Max-Age=0/);
    expect(SessionState.parse((await sessionOf(cookie)).json()).state).toBe('anonymous');
  });

  it('refuses even the right password and code while it lasts, without checking them', async () => {
    await lockAna();
    const rowsBefore = activityRows().length;

    advance(14 * MINUTE);
    const response = await login('ana', password);

    expect([response.statusCode, errorOf(response).code]).toEqual([423, 'ACCOUNT_LOCKED']);
    expect(cookieOf(response)).toBeUndefined();
    expect(activityRows()).toHaveLength(rowsBefore);
  });

  it('lets the person in again after 15 minutes', async () => {
    await lockAna();

    advance(LOCKOUT_MS);
    const signedIn = await signIn();

    expect(signedIn.second.statusCode).toBe(200);
    expect(userRow()).toMatchObject({ failed_attempts: 0, locked_until: null });
  });

  it('starts counting from zero after the lock ends', async () => {
    await lockAna();
    advance(LOCKOUT_MS);

    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      expect(errorOf(await login('ana', randomText())).code).toBe('INVALID_CREDENTIALS');
    }

    expect(userRow().failed_attempts).toBe(MAX_FAILED_ATTEMPTS - 1);
  });

  it('survives a restart of the API over the same database', async () => {
    await lockAna();
    await app.close();
    fixture.database.close();
    reopened = openDatabase(fixture.database.file, { clock: fixture.clock });
    app = startApp(reopened.db);
    await app.ready();

    const response = await login('ana', password);

    expect([response.statusCode, errorOf(response).code]).toEqual([423, 'ACCOUNT_LOCKED']);
  });

  it('keeps the failures counted before a restart', async () => {
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) await login('ana', randomText());
    await app.close();
    fixture.database.close();
    reopened = openDatabase(fixture.database.file, { clock: fixture.clock });
    app = startApp(reopened.db);
    await app.ready();

    const response = await login('ana', randomText());

    expect(errorOf(response).code).toBe('ACCOUNT_LOCKED');
  });

  it('only a complete login zeroes the counter', async () => {
    for (let i = 0; i < 3; i++) await login('ana', randomText());
    const cookie = cookieOf(await login('ana', password));
    expect(userRow().failed_attempts).toBe(3);

    await sendCode(validCode(), cookie);

    expect(userRow().failed_attempts).toBe(0);
  });

  it('adds the failures of two wrong logins made at the same time', async () => {
    await Promise.all([login('ana', randomText()), login('ana', randomText())]);

    expect(userRow().failed_attempts).toBe(2);
  });

  it('locks once, and starts only one lock, when the failures come in parallel', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => login('ana', randomText())));

    const codes = results.map((response) => errorOf(response).code);
    expect(codes.filter((code) => code === 'INVALID_CREDENTIALS')).toHaveLength(4);
    expect(codes.filter((code) => code === 'ACCOUNT_LOCKED')).toHaveLength(4);
    expect(activityRows().filter((row) => row.action === 'auth.locked')).toHaveLength(1);
    expect(activityRows().filter((row) => row.action === 'auth.login_failed')).toHaveLength(5);
  });

  it('records the failures and the lock in the activity, with the IP and without secrets', async () => {
    await lockAna();

    const rows = activityRows();
    expect(rows.map((row) => [row.action, row.details])).toEqual([
      ['auth.login_failed', { reason: 'password' }],
      ['auth.login_failed', { reason: 'password' }],
      ['auth.login_failed', { reason: 'password' }],
      ['auth.login_failed', { reason: 'password' }],
      ['auth.login_failed', { reason: 'code' }],
      [
        'auth.locked',
        { until: new Date(fixture.clock.now().getTime() + LOCKOUT_MS).toISOString() },
      ],
    ]);
    for (const row of rows) {
      expect(row.actor_user_id).toBe(anaId);
      expect(row.ip).toEqual(expect.any(String));
    }
  });

  it('does not close the sessions the account already has open', async () => {
    const { cookie } = await signIn();

    await lockAna();

    expect(SessionState.parse((await sessionOf(cookie)).json()).state).toBe('active');
  });

  it('ends the session of the code step when the account is locked from another browser', async () => {
    const waiting = cookieOf(await login('ana', password));
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) await login('ana', randomText());

    const response = await sendCode(validCode(), waiting);

    expect([response.statusCode, errorOf(response).code]).toEqual([423, 'ACCOUNT_LOCKED']);
    expect(SessionState.parse((await sessionOf(waiting)).json()).state).toBe('anonymous');
  });
});

describe('the record of a complete login', () => {
  it('records auth.login with the user and the IP, and nothing before the code', async () => {
    const first = await login('ana', password);
    expect(activityRows()).toEqual([]);

    await sendCode(validCode(), cookieOf(first));

    expect(activityRows()).toEqual([
      {
        actor_user_id: anaId,
        action: 'auth.login',
        details: {},
        ip: expect.any(String) as string,
      },
    ]);
  });
});

describe('the hash of the password', () => {
  it('is made again with the current parameters after a right password', async () => {
    const old = await oldHasher.hash(password);
    fixture.database.client
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(old, anaId);

    const response = await login('ana', password);

    expect(response.statusCode).toBe(200);
    const stored = userRow().password_hash;
    expect(stored).not.toBe(old);
    expect(hasher.needsRehash(stored)).toBe(false);
    expect(await hasher.verify(stored, password)).toBe(true);
  });

  it('is left alone when it already has the current parameters', async () => {
    const before = userRow().password_hash;

    await login('ana', password);

    expect(userRow().password_hash).toBe(before);
  });
});

describe('the limit per IP', () => {
  it('answers 429 to the 11th request in a minute, and the limit passes with the minute', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await login('nobody', randomText())).statusCode);

    expect(statuses).toEqual([...Array<number>(10).fill(400), 429]);
    const limited = await login('ana', password);
    expect([limited.statusCode, errorOf(limited).code]).toEqual([429, 'RATE_LIMITED']);

    advance(MINUTE + 1);
    expect((await login('ana', password)).statusCode).toBe(200);
  });

  it('counts the two steps together', async () => {
    const cookie = await fixture.signIn(anaId, 'totp_required');
    for (let i = 0; i < 10; i++) await login('nobody', randomText());

    const response = await sendCode(validCode(), cookie);

    expect(response.statusCode).toBe(429);
  });

  it('does not limit the routes that only read', async () => {
    for (let i = 0; i < 15; i++) expect((await sessionOf()).statusCode).toBe(200);
  });
});
