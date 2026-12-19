import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock, type FakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { UnknownRoleError } from './errors';
import { createSessionRepository } from './session-repository';
import {
  createSessionsService,
  LAST_USED_REFRESH_MS,
  SESSION_TTL_MS,
  STALE_GRACE_MS,
  type SessionsService,
} from './sessions';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

let database: TestDatabase;
let clock: FakeClock;
let sessions: SessionsService;
let userId: number;

function addUser(username: string): number {
  const now = clock.now().getTime();
  const { lastInsertRowid } = database.client
    .prepare(
      `INSERT INTO users (username, password_hash, must_change_password, password_changed_at,
                          created_at, updated_at)
       VALUES (?, 'x', ?, ?, ?, ?)`,
    )
    .run(username, username === 'novo' ? 1 : 0, now, now, now);
  return Number(lastInsertRowid);
}

beforeEach(() => {
  database = createTestDatabase();
  clock = createFakeClock();
  sessions = createSessionsService({
    repository: createSessionRepository(database.db),
    clock,
  });
  userId = addUser('ana');
});

afterEach(() => {
  database.cleanup();
});

const rowOf = (id: number) =>
  database.client.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Record<string, unknown>;

describe('create', () => {
  it('returns a 43-character base64url token and stores only its SHA-256', async () => {
    const { token, maxAgeSeconds } = await sessions.create(userId, 'active');

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(maxAgeSeconds).toBe(30 * 24 * 60 * 60);
    const stored = database.client.prepare('SELECT * FROM sessions').all();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.token_hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it('makes a different token every time', async () => {
    const first = await sessions.create(userId, 'active');
    const second = await sessions.create(userId, 'active');

    expect(first.token).not.toBe(second.token);
  });

  it('gives each stage its own cookie lifetime', async () => {
    expect((await sessions.create(userId, 'totp_required')).maxAgeSeconds).toBe(10 * 60);
    expect((await sessions.create(userId, 'first_access')).maxAgeSeconds).toBe(30 * 60);
  });

  it('keeps the origin and cuts the browser name to 256 characters', async () => {
    await sessions.create(userId, 'active', { ip: '203.0.113.9', userAgent: 'x'.repeat(400) });

    expect(rowOf(1)).toMatchObject({ ip: '203.0.113.9' });
    expect((rowOf(1).user_agent as string).length).toBe(256);
  });
});

describe('resolve', () => {
  it('resolves an active session with its user', async () => {
    const { token } = await sessions.create(userId, 'active');

    expect(await sessions.resolve(token)).toEqual({
      kind: 'valid',
      session: { id: 1, userId, username: 'ana', role: 'admin', stage: 'active' },
    });
  });

  it('resolves the profile of an Operator', async () => {
    const operator = addUser('bia');
    database.client.prepare("UPDATE users SET role = 'operator' WHERE id = ?").run(operator);
    const { token } = await sessions.create(operator, 'active');

    expect(await sessions.resolve(token)).toMatchObject({
      kind: 'valid',
      session: { username: 'bia', role: 'operator' },
    });
  });

  it('refuses a profile the code does not know, never reading it as admin', async () => {
    const { token } = await sessions.create(userId, 'active');
    database.client.exec('PRAGMA ignore_check_constraints = ON');
    database.client.prepare("UPDATE users SET role = 'root' WHERE id = ?").run(userId);
    database.client.exec('PRAGMA ignore_check_constraints = OFF');

    await expect(sessions.resolve(token)).rejects.toBeInstanceOf(UnknownRoleError);
  });

  it('treats a malformed or unknown token as unknown', async () => {
    await sessions.create(userId, 'active');

    expect(await sessions.resolve('')).toEqual({ kind: 'unknown' });
    expect(await sessions.resolve('curto')).toEqual({ kind: 'unknown' });
    expect(await sessions.resolve('é'.repeat(43))).toEqual({ kind: 'unknown' });
    expect(await sessions.resolve('A'.repeat(43))).toEqual({ kind: 'unknown' });
  });

  it('expires an active session 30 days after the last use', async () => {
    const { token } = await sessions.create(userId, 'active');

    // Looking at the edge with filterValid, which does not count as a use.
    clock.advance(SESSION_TTL_MS.active - 1);
    expect(await sessions.filterValid([1])).toEqual(new Set([1]));
    clock.advance(1);
    expect(await sessions.filterValid([1])).toEqual(new Set());
    expect(await sessions.resolve(token)).toEqual({ kind: 'expired' });
  });

  it('keeps the session alive when it is used every 29 days', async () => {
    const { token } = await sessions.create(userId, 'active');

    for (let round = 0; round < 4; round++) {
      clock.advance(29 * DAY);
      expect((await sessions.resolve(token)).kind).toBe('valid');
    }
  });

  it('writes last_used_at only after 5 minutes and asks for the cookie again then', async () => {
    const { token } = await sessions.create(userId, 'active');
    const created = clock.now().getTime();

    clock.advance(LAST_USED_REFRESH_MS);
    const early = await sessions.resolve(token);
    expect(early).toMatchObject({ kind: 'valid' });
    expect(early).not.toHaveProperty('refreshedMaxAgeSeconds');
    expect(rowOf(1).last_used_at).toBe(created);

    clock.advance(1);
    const late = await sessions.resolve(token);
    expect(late).toMatchObject({ kind: 'valid', refreshedMaxAgeSeconds: 30 * 24 * 60 * 60 });
    expect(rowOf(1).last_used_at).toBe(clock.now().getTime());
  });

  it('counts the login stages from the creation and never renews them', async () => {
    const totp = await sessions.create(userId, 'totp_required');
    const first = await sessions.create(userId, 'first_access');

    clock.advance(9 * MINUTE);
    expect(await sessions.resolve(totp.token)).toMatchObject({ kind: 'valid' });
    expect(await sessions.resolve(totp.token)).not.toHaveProperty('refreshedMaxAgeSeconds');
    clock.advance(MINUTE);
    expect(await sessions.resolve(totp.token)).toEqual({ kind: 'expired' });

    clock.advance(19 * MINUTE);
    expect(await sessions.resolve(first.token)).toMatchObject({ kind: 'valid' });
    clock.advance(MINUTE);
    expect(await sessions.resolve(first.token)).toEqual({ kind: 'expired' });
  });

  it('does not accept a revoked session', async () => {
    const { token } = await sessions.create(userId, 'active');

    expect(await sessions.revoke(1, 'logout')).toBe(true);

    expect(await sessions.resolve(token)).toEqual({ kind: 'expired' });
    expect(rowOf(1)).toMatchObject({ revoked_reason: 'logout' });
  });
});

describe('revoke', () => {
  it('ends a session once and reports false afterwards', async () => {
    await sessions.create(userId, 'active');

    expect(await sessions.revoke(1, 'logout')).toBe(true);
    expect(await sessions.revoke(1, 'other')).toBe(false);
    expect(rowOf(1)).toMatchObject({ revoked_reason: 'logout' });
  });

  it('ends every open session of a user, keeping the one named', async () => {
    const other = addUser('bia');
    const [mine, second, third] = [
      await sessions.create(userId, 'active'),
      await sessions.create(userId, 'active'),
      await sessions.create(userId, 'active'),
    ];
    const strangers = await sessions.create(other, 'active');

    const ended = await sessions.revokeAllOfUser(userId, { except: 2, reason: 'ended_by_user' });

    expect(ended).toBe(2);
    expect((await sessions.resolve(mine.token)).kind).toBe('expired');
    expect((await sessions.resolve(second.token)).kind).toBe('valid');
    expect((await sessions.resolve(third.token)).kind).toBe('expired');
    expect((await sessions.resolve(strangers.token)).kind).toBe('valid');
  });

  it('ends all of them when no exception is given', async () => {
    await sessions.create(userId, 'active');
    await sessions.create(userId, 'totp_required');

    expect(await sessions.revokeAllOfUser(userId)).toBe(2);
    expect(await sessions.revokeAllOfUser(userId)).toBe(0);
  });
});

describe('promote', () => {
  it('ends the old token and issues a new one at the new stage', async () => {
    const old = await sessions.create(userId, 'totp_required', { ip: '203.0.113.9' });

    const promoted = await sessions.promote(1, 'active');

    expect(promoted?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(promoted?.token).not.toBe(old.token);
    expect(promoted?.maxAgeSeconds).toBe(30 * 24 * 60 * 60);
    expect(await sessions.resolve(old.token)).toEqual({ kind: 'expired' });
    expect(await sessions.resolve(promoted?.token ?? '')).toMatchObject({
      kind: 'valid',
      session: { userId, stage: 'active' },
    });
    expect(rowOf(1)).toMatchObject({ revoked_reason: 'promoted' });
    expect(rowOf(2)).toMatchObject({ ip: '203.0.113.9', stage: 'active' });
  });

  it('starts the new session from the moment of the promotion', async () => {
    await sessions.create(userId, 'first_access');
    clock.advance(25 * MINUTE);

    const promoted = await sessions.promote(1, 'totp_required');

    clock.advance(9 * MINUTE);
    expect((await sessions.resolve(promoted?.token ?? '')).kind).toBe('valid');
  });

  it('does nothing when the session had already ended', async () => {
    await sessions.create(userId, 'totp_required');
    await sessions.revoke(1, 'logout');

    expect(await sessions.promote(1, 'active')).toBeUndefined();
    expect(database.client.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 1 });
  });
});

describe('filterValid', () => {
  it('keeps only the sessions that still let their owner in', async () => {
    await sessions.create(userId, 'active');
    await sessions.create(userId, 'active');
    await sessions.create(userId, 'totp_required');
    await sessions.revoke(2, 'logout');
    clock.advance(11 * MINUTE);

    expect(await sessions.filterValid([1, 2, 3, 99])).toEqual(new Set([1]));
    expect(await sessions.filterValid([])).toEqual(new Set());
  });
});

describe('deleteStale', () => {
  it('removes what ended or expired more than a day ago, and only that', async () => {
    const ended = await sessions.create(userId, 'active');
    await sessions.create(userId, 'active');
    await sessions.create(userId, 'totp_required');
    await sessions.create(userId, 'first_access');
    await sessions.revoke(1, 'logout');

    clock.advance(STALE_GRACE_MS);
    expect(await sessions.deleteStale()).toBe(0);

    // The signed-out one has been over for more than a day.
    clock.advance(1);
    expect(await sessions.deleteStale()).toBe(1);
    expect((await sessions.resolve(ended.token)).kind).toBe('unknown');

    // The 2FA step expired after 10 minutes, and a day went by from there.
    clock.advance(SESSION_TTL_MS.totp_required);
    expect(await sessions.deleteStale()).toBe(1);

    clock.advance(SESSION_TTL_MS.first_access - SESSION_TTL_MS.totp_required);
    expect(await sessions.deleteStale()).toBe(1);
    expect(database.client.prepare('SELECT id FROM sessions').all()).toEqual([{ id: 2 }]);
  });

  it('removes an active session once its 30 days and the extra day have passed', async () => {
    await sessions.create(userId, 'active');

    clock.advance(SESSION_TTL_MS.active + STALE_GRACE_MS);
    expect(await sessions.deleteStale()).toBe(0);
    clock.advance(1);
    expect(await sessions.deleteStale()).toBe(1);
  });
});

describe('firstAccessStep', () => {
  it('starts with the password and moves to the 2FA once the password is changed', async () => {
    const fresh = addUser('novo');

    expect(await sessions.firstAccessStep(fresh)).toBe('password');
    expect(await sessions.firstAccessStep(userId)).toBe('totp');
  });
});
