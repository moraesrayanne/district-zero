import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createFakeClock } from '../../platform/clock';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { createAuth } from '../auth';
import { encodeCursor } from './cursor';
import { createActivityRepository, type NewActivity } from './repository';
import { createActivityTimeline } from './timeline';

const START = Date.parse('2026-03-04T05:00:00.000Z');

let database: TestDatabase;
const logger = { warn: vi.fn() };

beforeEach(() => {
  database = createTestDatabase();
  logger.warn.mockClear();
});

afterEach(() => {
  database.cleanup();
});

function addUser(username: string): number {
  const now = START;
  const { lastInsertRowid } = database.client
    .prepare(
      `INSERT INTO users (username, password_hash, must_change_password, password_changed_at,
                          created_at, updated_at)
       VALUES (?, 'x', 0, ?, ?, ?)`,
    )
    .run(username, now, now, now);
  return Number(lastInsertRowid);
}

// Only the names are read from the users module, through its service.
const names = (db: Parameters<typeof createAuth>[0]) =>
  createAuth(db, {
    clock: createFakeClock(),
    activity: { record: vi.fn() },
    hasher: createPasswordHasher(),
    cipher: createSecretCipher(Buffer.alloc(32).toString('base64')),
  });

const repository = () => createActivityRepository(database.db);
const timeline = () => {
  return createActivityTimeline({
    repository: repository(),
    users: names(database.db),
    logger,
  });
};

// The n-th action, one second apart.
async function add(n: number, overrides: Partial<NewActivity> = {}): Promise<number> {
  return repository().insert({
    at: new Date(START + n * 1000),
    actorUserId: null,
    action: 'server.start',
    details: { n },
    ip: null,
    ...overrides,
  });
}

async function addMany(count: number) {
  for (let n = 1; n <= count; n += 1) await add(n);
}

const idsOf = (page: { items: { id: number }[] }) => page.items.map((item) => item.id);

describe('list', () => {
  it('is empty when nothing was recorded', async () => {
    expect(await timeline().list({ limit: 50 })).toEqual({ items: [], nextCursor: null });
  });

  it('reads 120 actions in pages of 50, 50 and 20, newest first, with none repeated or missing', async () => {
    await addMany(120);

    const first = await timeline().list({ limit: 50 });
    expect(first.nextCursor).not.toBeNull();
    const second = await timeline().list({ limit: 50, cursor: first.nextCursor ?? '' });
    expect(second.nextCursor).not.toBeNull();
    const third = await timeline().list({ limit: 50, cursor: second.nextCursor ?? '' });

    expect([first, second, third].map((page) => page.items.length)).toEqual([50, 50, 20]);
    expect(third.nextCursor).toBeNull();
    const all = [...idsOf(first), ...idsOf(second), ...idsOf(third)];
    expect(all).toEqual(Array.from({ length: 120 }, (_, index) => 120 - index));
  });

  it('says there is no next page when the last page is exactly full', async () => {
    await addMany(100);

    const first = await timeline().list({ limit: 50 });
    const second = await timeline().list({ limit: 50, cursor: first.nextCursor ?? '' });

    expect(second.items).toHaveLength(50);
    expect(second.nextCursor).toBeNull();
  });

  it('does not repeat an item when a new action arrives between two pages', async () => {
    await addMany(60);
    const first = await timeline().list({ limit: 50 });

    await add(61);
    const second = await timeline().list({ limit: 50, cursor: first.nextCursor ?? '' });

    expect(second.items).toHaveLength(10);
    expect(idsOf(second).filter((id) => idsOf(first).includes(id))).toEqual([]);
    expect(idsOf(second)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });

  it('breaks a tie between actions of the same instant by the id, losing none', async () => {
    for (let index = 0; index < 5; index += 1) await add(1);

    const first = await timeline().list({ limit: 2 });
    const second = await timeline().list({ limit: 2, cursor: first.nextCursor ?? '' });
    const third = await timeline().list({ limit: 2, cursor: second.nextCursor ?? '' });

    expect([idsOf(first), idsOf(second), idsOf(third)]).toEqual([[5, 4], [3, 2], [1]]);
    expect(third.nextCursor).toBeNull();
  });

  it('names the system, a user with their name and a user that does not exist', async () => {
    const ana = addUser('ana');
    await add(1, { actorUserId: null });
    await add(2, { actorUserId: ana, ip: '203.0.113.7' });
    await add(3, { actorUserId: 999 });

    const { items } = await timeline().list({ limit: 50 });

    expect(items.map((item) => item.author)).toEqual([
      { kind: 'unknown', id: 999 },
      { kind: 'user', id: ana, name: 'ana' },
      { kind: 'system' },
    ]);
  });

  it('gives the date in ISO 8601 UTC, the type and the details as they were recorded', async () => {
    await add(1, { action: 'mod.install', details: { mod: 'Example Mod' } });

    const { items } = await timeline().list({ limit: 50 });

    expect(items).toEqual([
      {
        id: 1,
        at: '2026-03-04T05:00:01.000Z',
        author: { kind: 'system' },
        action: 'mod.install',
        details: { mod: 'Example Mod' },
      },
    ]);
  });

  it('never returns the IP, in the items or in the cursor', async () => {
    const ana = addUser('ana');
    await addMany(3);
    await add(4, { actorUserId: ana, ip: '203.0.113.77' });

    const page = await timeline().list({ limit: 2 });

    expect(JSON.stringify(page)).not.toContain('203.0.113.77');
    expect(Object.keys(page.items[0] ?? {}).sort()).toEqual([
      'action',
      'at',
      'author',
      'details',
      'id',
    ]);
  });

  it('returns an item whose details no longer pass, with empty details, and warns', async () => {
    await add(1, { details: { big: 'x'.repeat(5000) } });
    await add(2);

    const { items } = await timeline().list({ limit: 50 });

    expect(items.map((item) => item.details)).toEqual([{ n: 2 }, {}]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('skips an action of a type it does not know, and warns', async () => {
    await add(1, { action: 'something.from_the_future' });
    await add(2);

    const { items } = await timeline().list({ limit: 50 });

    expect(idsOf({ items })).toEqual([2]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it.each(['not-a-cursor', '', encodeCursor({ at: 1, id: 1 }).slice(1)])(
    'refuses the cursor %j with a VALIDATION_ERROR',
    async (cursor) => {
      const error = await timeline()
        .list({ limit: 50, cursor })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect((error as AppError).message).not.toContain(cursor || 'unreachable');
    },
  );
});
