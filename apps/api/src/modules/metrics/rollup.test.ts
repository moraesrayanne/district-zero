import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createMetricsRepository, MINUTE_MS, type NewSample } from './repository';
import { createRollup, ROLLUP_DELAY_MS } from './rollup';
import { metricRollups } from './schema';
import { logger } from './test-support';

const MINUTE = new Date('2026-03-04T10:00:00.000Z').getTime();

let database: TestDatabase;
const clock = createFakeClock(new Date(MINUTE));

beforeEach(() => {
  database = createTestDatabase();
  clock.set(new Date(MINUTE));
  logger.error.mockClear();
});

afterEach(() => {
  database.cleanup();
});

function sample(offsetMs: number, overrides: Partial<NewSample> = {}): NewSample {
  return {
    at: new Date(MINUTE + offsetMs),
    state: 'running',
    cpuPercent: 10,
    memUsedBytes: 1_000,
    memLimitBytes: 8_000,
    netRxBps: 100,
    netTxBps: 200,
    diskUsedBytes: 40,
    diskTotalBytes: 100,
    ...overrides,
  };
}

async function setup(samples: NewSample[]) {
  const repository = createMetricsRepository(database.db);
  for (const row of samples) await repository.insertSample(row);
  const rollup = createRollup({ repository, clock, logger });
  const rows = () => database.db.select().from(metricRollups).orderBy(metricRollups.bucketStart);
  return { repository, rollup, rows };
}

const afterTheMinute = (minutes = 1) => new Date(MINUTE + minutes * MINUTE_MS + ROLLUP_DELAY_MS);

describe('the aggregate of a minute', () => {
  it('has the average and the maximum of the running samples', async () => {
    const { rollup, rows } = await setup([
      sample(0, { cpuPercent: 10, memUsedBytes: 1_000, netRxBps: 100, netTxBps: 400 }),
      sample(5_000, { cpuPercent: 30, memUsedBytes: 3_000, netRxBps: 300, netTxBps: 200 }),
      sample(10_000, { cpuPercent: 20, memUsedBytes: 2_000, netRxBps: null, netTxBps: null }),
    ]);

    clock.set(afterTheMinute());
    await rollup.tick();

    expect(await rows()).toEqual([
      {
        bucketStart: new Date(MINUTE),
        samples: 3,
        runningSamples: 3,
        stoppedSamples: 0,
        cpuAvg: 20,
        cpuMax: 30,
        memAvg: 2_000,
        memMax: 3_000,
        memLimit: 8_000,
        netRxAvg: 200,
        netTxAvg: 300,
        diskUsed: 40,
        diskTotal: 100,
      },
    ]);
  });

  it('leaves the stopped and unavailable samples out of the averages', async () => {
    const { rollup, rows } = await setup([
      sample(0, { cpuPercent: 40 }),
      sample(5_000, {
        state: 'stopped',
        cpuPercent: null,
        memUsedBytes: null,
        memLimitBytes: null,
        netRxBps: null,
        netTxBps: null,
      }),
      sample(10_000, {
        state: 'unavailable',
        cpuPercent: null,
        memUsedBytes: null,
        memLimitBytes: null,
        netRxBps: null,
        netTxBps: null,
      }),
    ]);

    clock.set(afterTheMinute());
    await rollup.tick();

    expect(await rows()).toMatchObject([
      { samples: 3, runningSamples: 1, stoppedSamples: 1, cpuAvg: 40, cpuMax: 40 },
    ]);
  });

  it('has no average when nothing ran, and still has the disk', async () => {
    const empty = {
      state: 'stopped',
      cpuPercent: null,
      memUsedBytes: null,
      memLimitBytes: null,
      netRxBps: null,
      netTxBps: null,
    } as const;
    const { rollup, rows } = await setup([sample(0, empty), sample(5_000, empty)]);

    clock.set(afterTheMinute());
    await rollup.tick();

    expect(await rows()).toMatchObject([
      { runningSamples: 0, cpuAvg: null, memAvg: null, memLimit: null, diskUsed: 40 },
    ]);
  });

  it('keeps the last disk value of the minute, ignoring samples without one', async () => {
    const { rollup, rows } = await setup([
      sample(0, { diskUsedBytes: 10, diskTotalBytes: 100 }),
      sample(5_000, { diskUsedBytes: 20, diskTotalBytes: 100 }),
      sample(10_000, { diskUsedBytes: null, diskTotalBytes: null }),
    ]);

    clock.set(afterTheMinute());
    await rollup.tick();

    expect(await rows()).toMatchObject([{ diskUsed: 20, diskTotal: 100 }]);
  });

  it('waits a few seconds after the turn of the minute', async () => {
    const { rollup, rows } = await setup([sample(0)]);

    clock.set(new Date(MINUTE + MINUTE_MS + ROLLUP_DELAY_MS - 1));
    await rollup.tick();
    expect(await rows()).toEqual([]);

    clock.advance(1);
    await rollup.tick();
    expect(await rows()).toHaveLength(1);
  });

  it('is the same when it runs twice', async () => {
    const { repository, rollup, rows } = await setup([sample(0), sample(5_000)]);
    clock.set(afterTheMinute());
    await rollup.tick();
    const once = await rows();

    await repository.rollupMinutes(MINUTE, MINUTE + MINUTE_MS);

    expect(await rows()).toEqual(once);
  });
});

describe('catching up', () => {
  it('creates the minutes that were missing when it starts', async () => {
    const { rollup, rows } = await setup([
      sample(0),
      sample(MINUTE_MS),
      sample(2 * MINUTE_MS),
      sample(3 * MINUTE_MS),
    ]);

    clock.set(afterTheMinute(3));
    await rollup.start();
    rollup.stop();

    expect((await rows()).map((row) => row.bucketStart.getTime())).toEqual([
      MINUTE,
      MINUTE + MINUTE_MS,
      MINUTE + 2 * MINUTE_MS,
    ]);
  });

  it('goes on from the last aggregate and fills the minute where the last run stopped', async () => {
    const { repository, rollup, rows } = await setup([sample(0), sample(5_000)]);
    clock.set(afterTheMinute());
    await rollup.tick();
    // A sample of the minute that arrived after it was aggregated, plus the next minute.
    await repository.insertSample(sample(30_000, { cpuPercent: 70 }));
    await repository.insertSample(sample(MINUTE_MS));

    const restarted = createRollup({ repository, clock, logger });
    clock.set(afterTheMinute(2));
    await restarted.start();
    restarted.stop();

    const stored = await rows();
    expect(stored.map((row) => row.samples)).toEqual([3, 1]);
    expect(stored[0]?.cpuMax).toBe(70);
  });

  it('aggregates each new minute as it closes', async () => {
    const { repository, rollup, rows } = await setup([sample(0)]);
    clock.set(afterTheMinute());
    await rollup.tick();
    await repository.insertSample(sample(MINUTE_MS + 5_000));

    clock.set(afterTheMinute(2));
    await rollup.tick();
    await rollup.tick();

    expect(await rows()).toHaveLength(2);
  });

  it('does nothing while there are no samples', async () => {
    const { rollup, rows } = await setup([]);

    clock.set(afterTheMinute(5));
    await rollup.tick();

    expect(await rows()).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });
});
