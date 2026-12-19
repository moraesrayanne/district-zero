import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createMetricsRepository } from './repository';
import {
  createRetention,
  DELETE_BATCH,
  ROLLUPS_RETENTION_MS,
  SAMPLES_RETENTION_MS,
} from './retention';
import { metricRollups, metricSamples } from './schema';
import { logger } from './test-support';

const NOW = new Date('2026-03-04T10:00:00.000Z');
const DAY_MS = 24 * 60 * 60_000;

let database: TestDatabase;
const clock = createFakeClock(NOW);

beforeEach(() => {
  database = createTestDatabase();
  clock.set(NOW);
  logger.error.mockClear();
});

afterEach(() => {
  database.cleanup();
});

const emptySample = (at: Date) => ({
  at,
  state: 'running' as const,
  cpuPercent: 1,
  memUsedBytes: 1,
  memLimitBytes: 2,
  netRxBps: 1,
  netTxBps: 1,
  diskUsedBytes: 1,
  diskTotalBytes: 2,
});

const emptyRollup = (bucketStart: Date) => ({
  bucketStart,
  samples: 12,
  runningSamples: 12,
});

const ago = (milliseconds: number) => new Date(clock.now().getTime() - milliseconds);

function setup() {
  const repository = createMetricsRepository(database.db);
  const retention = createRetention({ repository, clock, logger });
  const samples = () => database.db.select().from(metricSamples);
  const rollups = () => database.db.select().from(metricRollups);
  return { retention, samples, rollups };
}

describe('retention', () => {
  it('deletes the samples older than 24 hours and keeps the rest', async () => {
    const { retention, samples } = setup();
    await database.db
      .insert(metricSamples)
      .values([
        emptySample(ago(SAMPLES_RETENTION_MS + 1)),
        emptySample(ago(SAMPLES_RETENTION_MS - 60_000)),
        emptySample(ago(0)),
      ]);

    await retention.tick();

    expect((await samples()).map((row) => row.at)).toEqual([
      ago(SAMPLES_RETENTION_MS - 60_000),
      ago(0),
    ]);
  });

  it('deletes the aggregates older than 30 days and keeps the rest', async () => {
    const { retention, rollups } = setup();
    await database.db
      .insert(metricRollups)
      .values([
        emptyRollup(ago(ROLLUPS_RETENTION_MS + 60_000)),
        emptyRollup(ago(ROLLUPS_RETENTION_MS - DAY_MS)),
        emptyRollup(ago(60_000)),
      ]);

    await retention.tick();

    expect((await rollups()).map((row) => row.bucketStart)).toEqual([
      ago(ROLLUPS_RETENTION_MS - DAY_MS),
      ago(60_000),
    ]);
  });

  it('cleans with the clock moved 31 days ahead', async () => {
    const { retention, samples, rollups } = setup();
    await database.db.insert(metricSamples).values([emptySample(ago(0))]);
    await database.db.insert(metricRollups).values([emptyRollup(ago(0))]);

    clock.advance(31 * DAY_MS);
    await retention.tick();

    expect(await samples()).toEqual([]);
    expect(await rollups()).toEqual([]);
  });

  it('deletes in batches until nothing old is left', async () => {
    const { retention, samples } = setup();
    const old = ago(2 * DAY_MS);
    const total = DELETE_BATCH * 2 + 3;
    // Chunks, so a single statement does not go over the limit of parameters of SQLite.
    for (let done = 0; done < total; done += 1_000) {
      const count = Math.min(1_000, total - done);
      await database.db
        .insert(metricSamples)
        .values(Array.from({ length: count }, () => emptySample(old)));
    }
    await database.db.insert(metricSamples).values([emptySample(ago(0))]);

    await retention.tick();

    expect(await samples()).toHaveLength(1);
  });

  it('cleans when it starts', async () => {
    const { retention, samples } = setup();
    await database.db.insert(metricSamples).values([emptySample(ago(2 * DAY_MS))]);

    await retention.start();
    retention.stop();

    expect(await samples()).toEqual([]);
  });
});
