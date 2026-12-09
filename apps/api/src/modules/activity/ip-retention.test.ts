import { IP_RETENTION_DAYS } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { type Repeater } from '../../platform/scheduler';
import { IP_RETENTION_INTERVAL_MS, createIpRetention } from './ip-retention';
import { createActivityRepository } from './repository';
import { activity } from './schema';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60_000;
const IP = '203.0.113.77';

let fixture: SecurityFixture;
const logger = { info: vi.fn(), error: vi.fn() };

beforeEach(() => {
  fixture = createSecurityFixture();
  fixture.clock.set(NOW);
  logger.info.mockClear();
  logger.error.mockClear();
});

afterEach(() => {
  fixture.cleanup();
});

const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);
const rows = () => fixture.database.db.select().from(activity).orderBy(activity.id);

function setup(repeat?: Repeater) {
  const repository = createActivityRepository(fixture.database.db);
  const retention = createIpRetention({
    repository,
    sessions: fixture.sessions,
    clock: fixture.clock,
    logger,
    ...(repeat && { repeat }),
  });
  return { repository, retention };
}

async function record(repository: ReturnType<typeof createActivityRepository>, days: number) {
  await repository.insert({
    at: daysAgo(days),
    actorUserId: 5,
    action: 'auth.login',
    details: { method: 'password' },
    ip: IP,
  });
}

describe('the term', () => {
  it('is the 90 days of the shared constant', () => {
    expect(IP_RETENTION_DAYS).toBe(90);
  });
});

describe('tick', () => {
  it('wipes the IP of an action of 91 days, keeps those of 89 and 90, and keeps the rest of the row', async () => {
    const { repository, retention } = setup();
    await record(repository, 89);
    await record(repository, 90);
    await record(repository, 91);

    await retention.tick();

    expect((await rows()).map((row) => row.ip)).toEqual([IP, IP, null]);
    expect((await rows())[2]).toEqual({
      id: 3,
      at: daysAgo(91),
      actorUserId: 5,
      action: 'auth.login',
      details: { method: 'password' },
      ip: null,
    });
  });

  it('counts the term from the date of the action, so the 90 days are reached at the next cycle', async () => {
    const { repository, retention } = setup();
    await record(repository, 90);

    await retention.tick();
    expect((await rows())[0]?.ip).toBe(IP);

    fixture.clock.set(new Date(NOW.getTime() + 6 * 60 * 60_000));
    await retention.tick();
    expect((await rows())[0]?.ip).toBeNull();
  });

  it('wipes nothing the second time in a row', async () => {
    const { repository, retention } = setup();
    await record(repository, 120);

    await retention.tick();
    await retention.tick();

    expect(logger.info.mock.calls.map((call) => call[0] as unknown)).toEqual([
      { activities: 1, sessions: 0 },
      { activities: 0, sessions: 0 },
    ]);
  });

  it('wipes the IP of a session created more than 90 days ago, and only that one', async () => {
    const { retention } = setup();
    const userId = fixture.addUser('ana');
    fixture.clock.set(daysAgo(91));
    await fixture.sessions.create(userId, 'active', { ip: IP });
    fixture.clock.set(daysAgo(10));
    await fixture.sessions.create(userId, 'active', { ip: IP });
    fixture.clock.set(NOW);

    await retention.tick();

    const ips = fixture.database.client
      .prepare('SELECT id, ip FROM sessions ORDER BY id')
      .all() as { id: number; ip: string | null }[];
    expect(ips).toEqual([
      { id: 1, ip: null },
      { id: 2, ip: IP },
    ]);
    expect(logger.info).toHaveBeenCalledWith({ activities: 0, sessions: 1 }, expect.any(String));
  });

  it('logs only the counts: no IP, user or date', async () => {
    const { repository, retention } = setup();
    await record(repository, 120);

    await retention.tick();

    const logged = JSON.stringify(logger.info.mock.calls);
    expect(logged).not.toContain(IP);
    expect(logged).not.toContain('2026');
    expect(logged).not.toContain('auth.login');
  });

  it('logs the failure and does not throw', async () => {
    const { retention } = setup();
    const failing = createIpRetention({
      repository: { purgeIpsBefore: () => Promise.reject(new Error('disk full')) },
      sessions: fixture.sessions,
      clock: fixture.clock,
      logger,
    });

    await expect(failing.tick()).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledTimes(1);
    await retention.tick();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe('start and stop', () => {
  function fakeRepeater() {
    const stop = vi.fn();
    let task: (() => Promise<void>) | undefined;
    let interval = 0;
    const repeat: Repeater = (next, ms) => {
      task = next;
      interval = ms;
      return stop;
    };
    return {
      repeat,
      stop,
      cycle: () => task?.(),
      get interval() {
        return interval;
      },
    };
  }

  it('wipes at once on start and repeats every 6 hours', async () => {
    const timer = fakeRepeater();
    const { repository, retention } = setup(timer.repeat);
    await record(repository, 100);

    await retention.start();

    expect((await rows())[0]?.ip).toBeNull();
    expect(timer.interval).toBe(6 * 60 * 60_000);
    expect(IP_RETENTION_INTERVAL_MS).toBe(timer.interval);

    await record(repository, 100);
    await timer.cycle();
    expect((await rows())[1]?.ip).toBeNull();
  });

  it('does not start twice, and stops the timer on stop', async () => {
    const timer = fakeRepeater();
    const { retention } = setup(timer.repeat);

    await retention.start();
    await retention.start();
    retention.stop();
    retention.stop();

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(timer.stop).toHaveBeenCalledTimes(1);
  });

  it('goes on with the next cycle after one that failed', async () => {
    const timer = fakeRepeater();
    const purge = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error('locked'))
      .mockResolvedValue(2);
    const retention = createIpRetention({
      repository: { purgeIpsBefore: purge },
      sessions: fixture.sessions,
      clock: fixture.clock,
      logger,
      repeat: timer.repeat,
    });

    await retention.start();
    await timer.cycle();

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({ activities: 2, sessions: 0 }, expect.any(String));
  });
});
