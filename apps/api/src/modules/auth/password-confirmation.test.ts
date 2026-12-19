import { randomBytes } from 'node:crypto';
import { ErrorResponse, SessionState, withPasswordConfirmation } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../../app/http';
import { createSecurityFixture, TEST_ORIGIN, type SecurityFixture } from '../../app/test-support';
import { createPasswordHasher } from '../../platform/crypto';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import {
  createAuthRoutes,
  createFakePasswordConfirmation,
  createFirstAccess,
  createLogin,
  createPasswordConfirmation,
  createAuth,
} from './index';
import { createSecretCipher } from '../../platform/crypto';
import { CONFIRMATION_RATE_LIMIT } from './password-confirmation';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from './login-service';
import { createUserRepository } from './repository';

const hasher = createPasswordHasher({ params: { memory: 64, passes: 1, parallelism: 1 } });
// Generated, never written down: the values only exist while the suite runs.
const randomText = () => randomBytes(12).toString('base64url');

let fixture: SecurityFixture;
let logs: ReturnType<typeof createCapturedLogger>;
let app: ReturnType<typeof buildApp>;
let password: string;
let anaId: number;
let cookie: string;
let handled: unknown[];
let verify: ReturnType<typeof vi.fn<(hash: string, password: string) => Promise<boolean>>>;

const Sensitive = withPasswordConfirmation(z.strictObject({ note: z.string() }));

beforeEach(async () => {
  fixture = createSecurityFixture();
  logs = createCapturedLogger({ env: 'test', logLevel: 'trace' });
  password = randomText();
  handled = [];
  const { db } = fixture.database;

  const user = await createUserRepository(db).create({
    username: 'ana',
    passwordHash: await hasher.hash(password),
    mustChangePassword: false,
    temporaryPasswordExpiresAt: null,
    now: fixture.clock.now(),
  });
  anaId = user.id;
  cookie = await fixture.signIn(anaId);

  const { sessions, clock } = fixture;
  const activity = createActivity(db, { clock, events: new EventBus(), logger: logs.logger });
  verify = vi.fn((hash: string, typed: string) => hasher.verify(hash, typed));
  const confirmation = createPasswordConfirmation(db, {
    hasher: { verify },
    sessions,
    clock,
    activity,
  });
  const auth = createAuth(db, {
    clock,
    activity,
    hasher,
    cipher: createSecretCipher(randomBytes(32).toString('base64')),
  });
  const login = createLogin(db, { auth, sessions, hasher, clock, activity, logger: logs.logger });
  const firstAccess = createFirstAccess(db, { auth, sessions, hasher, clock, activity });

  // A sensitive route of a made-up module: what E7-07, E8-04 and #50 will do.
  const sensitive: FastifyPluginCallbackZod = (instance, _options, done) => {
    instance.post(
      '/api/test/sensitive',
      {
        schema: { body: Sensitive },
        preHandler: confirmation.requirePasswordConfirmation(),
        config: { permission: 'any' },
      },
      (request) => {
        handled.push(request.body);
        return { ok: true };
      },
    );
    done();
  };
  app = buildApp({
    logger: logs.logger,
    routes: [sensitive, createAuthRoutes({ sessions, login, firstAccess, activity })],
    protection: { sessions, publicOrigin: TEST_ORIGIN },
  });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  fixture.cleanup();
});

type Reply = Awaited<ReturnType<typeof app.inject>>;

const confirm = (typed: string, options: { ip?: string; cookie?: string; extra?: object } = {}) =>
  app.inject({
    method: 'POST',
    url: '/api/test/sensitive',
    headers: fixture.browserHeaders(options.cookie ?? cookie),
    payload: { note: 'hello', password: typed, ...options.extra },
    ...(options.ip && { remoteAddress: options.ip }),
  });
const errorOf = (response: Reply) => ErrorResponse.parse(response.json());
const userRow = () =>
  fixture.database.client
    .prepare('SELECT failed_attempts, locked_until FROM users WHERE id = ?')
    .get(anaId) as { failed_attempts: number; locked_until: number | null };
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
const wrong = () => `${password}x`;

describe('requirePasswordConfirmation', () => {
  it('runs the handler with the right password, and the handler never receives it', async () => {
    const response = await confirm(password);

    expect(response.statusCode).toBe(200);
    expect(handled).toEqual([{ note: 'hello' }]);
    expect(JSON.stringify(handled)).not.toContain(password);
  });

  it('refuses a wrong password with 403 INVALID_PASSWORD, never 401, and changes nothing', async () => {
    const response = await confirm(wrong());

    expect(response.statusCode).toBe(403);
    expect(errorOf(response).code).toBe('INVALID_PASSWORD');
    expect(handled).toEqual([]);
    expect(userRow().failed_attempts).toBe(1);
  });

  it('records the failure in the Atividade, with the author and the IP, and without the password', async () => {
    await confirm(wrong(), { ip: '203.0.113.9' });

    expect(activityRows()).toEqual([
      {
        actor_user_id: anaId,
        action: 'auth.password_confirm_failed',
        details: {},
        ip: '203.0.113.9',
      },
    ]);
    const everywhere = JSON.stringify(activityRows()) + logs.text();
    expect(everywhere).not.toContain(password);
    expect(everywhere).not.toContain(wrong());
  });

  it('counts the failures with the login: the fifth locks the account for 15 minutes', async () => {
    for (let attempt = 1; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
      expect((await confirm(wrong())).statusCode).toBe(403);
    }

    const fifth = await confirm(wrong());

    expect(fifth.statusCode).toBe(423);
    const locked = errorOf(fifth);
    expect(locked.code).toBe('ACCOUNT_LOCKED');
    expect(locked.details).toEqual({
      lockedUntil: new Date(fixture.clock.now().getTime() + LOCKOUT_MS).toISOString(),
    });
    expect(activityRows().map((row) => row.action)).toEqual([
      ...Array<string>(MAX_FAILED_ATTEMPTS).fill('auth.password_confirm_failed'),
      'auth.locked',
    ]);
  });

  it('answers 423 without checking the password while locked, even with the right one', async () => {
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) await confirm(wrong());
    verify.mockClear();

    const response = await confirm(password);

    expect(response.statusCode).toBe(423);
    expect(verify).not.toHaveBeenCalled();
    expect(userRow().failed_attempts).toBe(0);
    expect(handled).toEqual([]);
  });

  it('keeps the open sessions alive during the lock, but the lock stops the login too', async () => {
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) await confirm(wrong());

    const session = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie },
    });
    expect(SessionState.parse(session.json())).toMatchObject({ state: 'active' });

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: fixture.browserHeaders(),
      payload: { username: 'ana', password },
    });
    expect(login.statusCode).toBe(423);
    expect(errorOf(login).code).toBe('ACCOUNT_LOCKED');
  });

  it('accepts the right password again once the 15 minutes have passed', async () => {
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) await confirm(wrong());

    fixture.clock.advance(LOCKOUT_MS - 1);
    expect((await confirm(password)).statusCode).toBe(423);
    fixture.clock.advance(1);
    expect((await confirm(password)).statusCode).toBe(200);
  });

  it('zeroes the count with the right password', async () => {
    await confirm(wrong());
    await confirm(wrong());
    expect(userRow().failed_attempts).toBe(2);

    await confirm(password);

    expect(userRow().failed_attempts).toBe(0);
  });

  it('answers 400 for a body without the password, and counts no failure', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/test/sensitive',
      headers: fixture.browserHeaders(cookie),
      payload: { note: 'hello' },
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('VALIDATION_ERROR');
    expect(handled).toEqual([]);
    expect(userRow().failed_attempts).toBe(0);
  });

  it('is behind the session: with no session the answer is the 401 of the protection', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/test/sensitive',
      headers: fixture.browserHeaders(),
      payload: { note: 'hello', password },
    });

    expect(response.statusCode).toBe(401);
    expect(verify).not.toHaveBeenCalled();
  });

  describe('the limit per IP', () => {
    it('answers 429 after 10 attempts in a minute, even with the right password, then lets go', async () => {
      for (let attempt = 0; attempt < CONFIRMATION_RATE_LIMIT.max; attempt += 1) {
        expect((await confirm(password, { ip: '203.0.113.1' })).statusCode).toBe(200);
      }

      const blocked = await confirm(password, { ip: '203.0.113.1' });
      expect(blocked.statusCode).toBe(429);
      expect(errorOf(blocked).code).toBe('RATE_LIMITED');

      fixture.clock.advance(CONFIRMATION_RATE_LIMIT.windowMs + 1);
      expect((await confirm(password, { ip: '203.0.113.1' })).statusCode).toBe(200);
    });

    it('counts each IP on its own', async () => {
      for (let attempt = 0; attempt < CONFIRMATION_RATE_LIMIT.max; attempt += 1) {
        await confirm(password, { ip: '203.0.113.1' });
      }

      expect((await confirm(password, { ip: '203.0.113.2' })).statusCode).toBe(200);
    });

    it('does not check the password of a request that the limit refused', async () => {
      for (let attempt = 0; attempt < CONFIRMATION_RATE_LIMIT.max; attempt += 1) {
        await confirm(password, { ip: '203.0.113.1' });
      }
      verify.mockClear();

      await confirm(wrong(), { ip: '203.0.113.1' });

      expect(verify).not.toHaveBeenCalled();
      expect(userRow().failed_attempts).toBe(0);
    });
  });

  it('is not tricked by a session of another account: it asks for the password of the session', async () => {
    const otherId = fixture.addUser('bob');
    const otherCookie = await fixture.signIn(otherId);

    const response = await confirm(password, { cookie: otherCookie });

    expect(response.statusCode).toBe(403);
    expect(handled).toEqual([]);
  });
});

describe('createFakePasswordConfirmation', () => {
  function appWith(fake: ReturnType<typeof createFakePasswordConfirmation>) {
    const received: unknown[] = [];
    const plugin: FastifyPluginCallbackZod = (instance, _options, done) => {
      instance.post(
        '/api/test/sensitive',
        {
          schema: { body: Sensitive },
          preHandler: fake.requirePasswordConfirmation(),
          config: { permission: 'any' },
        },
        (request) => {
          received.push(request.body);
          return { ok: true };
        },
      );
      done();
    };
    return {
      received,
      app: buildApp({
        logger: logs.logger,
        routes: [plugin],
        protection: fixture.protection,
      }),
    };
  }

  it('accepts the configured password and takes it out of the body', async () => {
    const fake = createFakePasswordConfirmation('right');
    const rig = appWith(fake);

    const response = await rig.app.inject({
      method: 'POST',
      url: '/api/test/sensitive',
      headers: fixture.browserHeaders(cookie),
      payload: { note: 'hello', password: 'right' },
    });

    expect(response.statusCode).toBe(200);
    expect(rig.received).toEqual([{ note: 'hello' }]);
    expect(fake.calls).toEqual([
      { userId: anaId, password: 'right', ip: expect.any(String) as string },
    ]);
    await rig.app.close();
  });

  it('refuses any other password with 403 INVALID_PASSWORD', async () => {
    const fake = createFakePasswordConfirmation('right');
    const rig = appWith(fake);

    const response = await rig.app.inject({
      method: 'POST',
      url: '/api/test/sensitive',
      headers: fixture.browserHeaders(cookie),
      payload: { note: 'hello', password: 'other' },
    });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response).code).toBe('INVALID_PASSWORD');
    expect(rig.received).toEqual([]);
    await rig.app.close();
  });

  it('can be called without the hook', async () => {
    const fake = createFakePasswordConfirmation();

    await expect(
      fake.confirmPassword({ userId: 1, password: 'correct-password' }),
    ).resolves.toBeUndefined();
    await expect(fake.confirmPassword({ userId: 1, password: 'nope' })).rejects.toMatchObject({
      code: 'INVALID_PASSWORD',
    });
  });
});
