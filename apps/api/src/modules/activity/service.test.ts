import { type DzEvent } from '@dz/shared/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createActivity } from './index';
import { createActivityRepository } from './repository';
import { activity } from './schema';
import { createActivityService } from './service';

const NOW = new Date('2026-03-04T05:06:07.000Z');

let database: TestDatabase;
let events: EventBus;
let published: DzEvent[];
const logger = { error: vi.fn() };
const clock = createFakeClock(NOW);

beforeEach(() => {
  database = createTestDatabase();
  events = new EventBus();
  published = [];
  events.subscribe((event) => published.push(event));
  logger.error.mockClear();
  clock.set(NOW);
});

afterEach(() => {
  database.cleanup();
});

const service = () => createActivity(database.db, { clock, events, logger });
const rows = () => database.db.select().from(activity);

describe('record', () => {
  it('stores the author, action, details, date and IP of a user', async () => {
    await service().record({
      actor: 5,
      action: 'auth.login',
      details: { method: 'password' },
      ip: '203.0.113.7',
    });

    expect(await rows()).toEqual([
      {
        id: 1,
        at: NOW,
        actorUserId: 5,
        action: 'auth.login',
        details: { method: 'password' },
        ip: '203.0.113.7',
      },
    ]);
  });

  it('takes the date from the clock, in UTC milliseconds', async () => {
    clock.set(new Date('2026-12-31T23:59:59.999Z'));

    await service().record({ actor: 5, action: 'server.start' });

    const row = database.client.prepare('SELECT at FROM activity').get();
    expect(row?.at).toBe(Date.parse('2026-12-31T23:59:59.999Z'));
  });

  it('stores the System as a null author and no IP', async () => {
    await service().record({ actor: 'system', action: 'server.start', details: { source: 'cli' } });

    const [row] = await rows();
    expect(row).toMatchObject({ actorUserId: null, ip: null, details: { source: 'cli' } });
  });

  it('accepts a user without an IP and details defaulting to an empty object', async () => {
    await service().record({ actor: 5, action: 'mod.install' });

    const [row] = await rows();
    expect(row).toMatchObject({ actorUserId: 5, ip: null, details: {} });
  });

  it('keeps one row per call, with growing ids', async () => {
    await service().record({ actor: 5, action: 'auth.login' });
    await service().record({ actor: 6, action: 'auth.login_failed', ip: '2001:db8::1' });

    expect((await rows()).map((row) => row.id)).toEqual([1, 2]);
  });

  it('refuses an activity of the System with an IP', async () => {
    await expect(
      service().record({ actor: 'system', action: 'server.start', ip: '203.0.113.7' }),
    ).rejects.toThrow('system');

    expect(await rows()).toEqual([]);
    expect(published).toEqual([]);
  });

  it('refuses details above 4 KB and accepts exactly 4 KB', async () => {
    const overhead = JSON.stringify({ text: '' }).length;
    const atLimit = { text: 'a'.repeat(4096 - overhead) };

    await expect(
      service().record({ actor: 5, action: 'mod.install', details: { text: `${atLimit.text}a` } }),
    ).rejects.toThrow();
    expect(await rows()).toEqual([]);

    await service().record({ actor: 5, action: 'mod.install', details: atLimit });
    expect(await rows()).toHaveLength(1);
  });

  it.each([
    ['an unknown action', { actor: 5, action: 'nope.nope' }],
    ['an actor that is not a user id nor the System', { actor: 0, action: 'auth.login' }],
    ['an empty IP', { actor: 5, action: 'auth.login', ip: '' }],
  ])('refuses %s', async (_name, input) => {
    await expect(service().record(input as never)).rejects.toThrow();

    expect(await rows()).toEqual([]);
  });

  it('publishes the id on the bus after storing, without the IP', async () => {
    await service().record({ actor: 5, action: 'auth.login', ip: '203.0.113.7' });
    await service().record({ actor: 'system', action: 'server.start' });

    expect(published).toEqual([
      { type: 'activity', data: { id: 1 } },
      { type: 'activity', data: { id: 2 } },
    ]);
    expect(JSON.stringify(published)).not.toContain('203.0.113.7');
  });

  it('logs and publishes nothing when the write fails, without throwing', async () => {
    const failure = new Error('disk full');
    const failing = createActivityService({
      repository: { insert: () => Promise.reject(failure) },
      clock,
      events,
      logger,
    });

    await expect(failing.record({ actor: 5, action: 'auth.login' })).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, action: 'auth.login' },
      expect.any(String),
    );
    expect(published).toEqual([]);
  });

  it('does not log the IP nor the details when the write fails', async () => {
    const failing = createActivityService({
      repository: { insert: () => Promise.reject(new Error('x')) },
      clock,
      events,
      logger,
    });

    await failing.record({ actor: 5, action: 'auth.login', details: { a: 1 }, ip: '203.0.113.7' });

    expect(JSON.stringify(logger.error.mock.calls[0]?.[0])).not.toContain('203.0.113.7');
  });
});

describe('the activity table', () => {
  it('comes from the real migrations, with an index on the date', () => {
    const indexes = database.client.prepare("PRAGMA index_list('activity')").all();

    expect(indexes.map((index) => index.name)).toContain('activity_at_idx');
  });

  it('is written through the repository as the service does', async () => {
    const id = await createActivityRepository(database.db).insert({
      at: NOW,
      actorUserId: null,
      action: 'server.start',
      details: {},
      ip: null,
    });

    expect(id).toBe(1);
  });
});
