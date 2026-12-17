import { PLAYER_HISTORY_RETENTION_DAYS } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { type Repeater } from '../../platform/scheduler';
import { createPlayerSessionsRepository } from './repository';
import { PLAYER_HISTORY_INTERVAL_MS, createPlayerHistoryRetention } from './retention';
import { playerSessions } from './schema';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60_000;

let database: TestDatabase;
const clock = createFakeClock(NOW);
const logger = { info: vi.fn(), error: vi.fn() };

beforeEach(() => {
  database = createTestDatabase();
  clock.set(NOW);
  logger.info.mockClear();
  logger.error.mockClear();
});

afterEach(() => {
  database.cleanup();
});

const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);
const names = async () =>
  (await database.db.select().from(playerSessions).orderBy(playerSessions.id)).map(
    (row) => row.name,
  );

function setup(repeat?: Repeater) {
  const repository = createPlayerSessionsRepository(database.db);
  const retention = createPlayerHistoryRetention({
    repository,
    clock,
    logger,
    ...(repeat && { repeat }),
  });
  return { repository, retention };
}

describe('the retention of the player history', () => {
  it('deletes the visit older than the term on the next cycle and keeps the one inside it', async () => {
    const { repository, retention } = setup();
    await repository.open({
      name: 'Jogador1',
      joinedAt: daysAgo(PLAYER_HISTORY_RETENTION_DAYS + 1),
    });
    await repository.open({
      name: 'Jogador2',
      joinedAt: daysAgo(PLAYER_HISTORY_RETENTION_DAYS - 1),
    });

    await retention.tick();

    expect(await names()).toEqual(['Jogador2']);
  });

  it('keeps a visit of exactly the term until the next cycle', async () => {
    const { repository, retention } = setup();
    await repository.open({ name: 'Jogador1', joinedAt: daysAgo(PLAYER_HISTORY_RETENTION_DAYS) });

    await retention.tick();
    expect(await names()).toEqual(['Jogador1']);

    clock.set(new Date(NOW.getTime() + 1000));
    await retention.tick();
    expect(await names()).toEqual([]);
  });

  it('says only how many were deleted, never who', async () => {
    const { repository, retention } = setup();
    await repository.open({
      name: 'Jogador1',
      joinedAt: daysAgo(PLAYER_HISTORY_RETENTION_DAYS + 5),
    });

    await retention.tick();

    expect(logger.info).toHaveBeenCalledWith({ deleted: 1 }, expect.any(String));
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('Jogador1');
  });

  it('cleans on start and then once a day, and stops when asked', async () => {
    const cycle: { run: (() => Promise<void>) | null } = { run: null };
    const stopRepeating = vi.fn();
    const repeat: Repeater = (run, ms) => {
      expect(ms).toBe(PLAYER_HISTORY_INTERVAL_MS);
      expect(ms).toBe(DAY_MS);
      cycle.run = run;
      return stopRepeating;
    };
    const { repository, retention } = setup(repeat);
    await repository.open({
      name: 'Jogador1',
      joinedAt: daysAgo(PLAYER_HISTORY_RETENTION_DAYS + 1),
    });

    await retention.start();
    expect(await names()).toEqual([]);

    await repository.open({
      name: 'Jogador2',
      joinedAt: daysAgo(PLAYER_HISTORY_RETENTION_DAYS + 1),
    });
    await cycle.run?.();
    expect(await names()).toEqual([]);

    retention.stop();
    expect(stopRepeating).toHaveBeenCalledOnce();
  });

  it('logs the failure and keeps going when the cleanup throws', async () => {
    const retention = createPlayerHistoryRetention({
      repository: { purgeBefore: () => Promise.reject(new Error('disk full')) },
      clock,
      logger,
    });

    await expect(retention.tick()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledOnce();
  });
});
