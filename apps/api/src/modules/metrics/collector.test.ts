import { type ContainerStats } from '@dz/shared/controller';
import { DzEvent } from '@dz/shared/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createCollector, DISK_INTERVAL_MS, SAMPLE_INTERVAL_MS } from './collector';
import { createMetricsRepository } from './repository';
import { metricSamples } from './schema';
import { events, fakeDisk, logger, stats } from './test-support';

const START = new Date('2026-03-04T10:00:00.000Z');

let database: TestDatabase;
const clock = createFakeClock(START);

beforeEach(() => {
  database = createTestDatabase();
  clock.set(START);
  events.publish.mockClear();
  logger.warn.mockClear();
  logger.info.mockClear();
  logger.error.mockClear();
});

afterEach(() => {
  database.cleanup();
});

function setup(getStats: () => Promise<ContainerStats | null>) {
  const { disk, read } = fakeDisk();
  const collector = createCollector({
    controller: { getStats },
    disk,
    repository: createMetricsRepository(database.db),
    clock,
    events,
    logger,
  });
  const rows = () => database.db.select().from(metricSamples);
  return { collector, read, rows };
}

describe('a sample of a running container', () => {
  it('stores the cpu of the whole machine, the memory and the disk', async () => {
    const { collector, rows } = setup(() =>
      Promise.resolve(stats({ cpuPercent: 150, memoryBytes: 3_000 })),
    );

    await collector.tick();

    expect(await rows()).toEqual([
      {
        id: 1,
        at: START,
        state: 'running',
        cpuPercent: 37.5,
        memUsedBytes: 3_000,
        memLimitBytes: 8_000,
        netRxBps: null,
        netTxBps: null,
        diskUsedBytes: 40,
        diskTotalBytes: 100,
      },
    ]);
  });

  it('turns the counters of the network into a rate from the second sample on', async () => {
    let received = 1_000;
    const { collector, rows } = setup(() =>
      Promise.resolve(stats({ networkRxBytes: received, networkTxBytes: received * 2 })),
    );

    await collector.tick();
    clock.advance(SAMPLE_INTERVAL_MS);
    received += 2_500;
    await collector.tick();

    const [, second] = await rows();
    expect(second).toMatchObject({ netRxBps: 500, netTxBps: 1_000 });
  });

  it('has no rate after a restart of the container (counters that went back)', async () => {
    const counters = [5_000, 100];
    const { collector, rows } = setup(() =>
      Promise.resolve(stats({ networkRxBytes: counters.shift() ?? 0 })),
    );

    await collector.tick();
    clock.advance(SAMPLE_INTERVAL_MS);
    await collector.tick();

    const [, second] = await rows();
    expect(second).toMatchObject({ state: 'running', netRxBps: null, netTxBps: null });
    expect(second?.cpuPercent).toBe(25);
  });

  it('dates the sample with the clock of the API, not the one of the controller', async () => {
    const { collector, rows } = setup(() =>
      Promise.resolve(stats({ observedAt: '2020-01-01T00:00:00.000Z' })),
    );

    await collector.tick();

    expect((await rows())[0]?.at).toEqual(START);
  });
});

describe('the event', () => {
  it('publishes every stored sample in the format of the contract', async () => {
    const { collector } = setup(() => Promise.resolve(stats({ cpuPercent: 150 })));

    await collector.tick();

    expect(events.publish).toHaveBeenCalledTimes(1);
    const event = events.publish.mock.calls[0]?.[0];
    expect(DzEvent.parse(event)).toEqual({
      type: 'metrics.sample',
      data: {
        at: START.toISOString(),
        state: 'running',
        cpu: 37.5,
        memUsed: 2_000,
        memLimit: 8_000,
        netRx: null,
        netTx: null,
        diskUsed: 40,
        diskTotal: 100,
      },
    });
  });

  it('publishes the unavailable and stopped samples too, so the chart knows', async () => {
    const { collector } = setup(() => Promise.resolve(null));

    await collector.tick();

    expect(events.publish).toHaveBeenCalledWith({
      type: 'metrics.sample',
      data: expect.objectContaining({ state: 'stopped', cpu: null }) as unknown,
    });
  });

  it('publishes nothing when the sample could not be stored', async () => {
    const { collector } = setup(() => Promise.resolve(stats()));
    database.close();

    await collector.tick();

    expect(events.publish).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe('a sample of a stopped container', () => {
  it('keeps only the disk', async () => {
    const { collector, rows } = setup(() => Promise.resolve(null));

    await collector.tick();

    expect(await rows()).toEqual([
      {
        id: 1,
        at: START,
        state: 'stopped',
        cpuPercent: null,
        memUsedBytes: null,
        memLimitBytes: null,
        netRxBps: null,
        netTxBps: null,
        diskUsedBytes: 40,
        diskTotalBytes: 100,
      },
    ]);
  });
});

describe('a controller that does not answer', () => {
  it('stores an unavailable sample, warns once and tells when it is back', async () => {
    let answer: ContainerStats | null | Error = new Error('connection refused');
    const { collector, rows } = setup(() =>
      answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
    );

    await collector.tick();
    clock.advance(SAMPLE_INTERVAL_MS);
    await collector.tick();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.info).not.toHaveBeenCalled();

    answer = stats();
    clock.advance(SAMPLE_INTERVAL_MS);
    await collector.tick();

    const stored = await rows();
    expect(stored.map((row) => row.state)).toEqual(['unavailable', 'unavailable', 'running']);
    expect(stored[0]).toMatchObject({ cpuPercent: null, memUsedBytes: null, diskUsedBytes: 40 });
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('the disk', () => {
  it('is read once a minute and repeated in the samples in between', async () => {
    const { collector, read } = setup(() => Promise.resolve(stats()));

    await collector.tick();
    clock.advance(SAMPLE_INTERVAL_MS);
    await collector.tick();
    expect(read).toHaveBeenCalledTimes(1);

    clock.advance(DISK_INTERVAL_MS);
    await collector.tick();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('is null in the sample, with a warning, when it cannot be read, and the rest goes on', async () => {
    const { collector, read, rows } = setup(() => Promise.resolve(stats()));
    read.mockRejectedValue(new Error('EIO'));

    await collector.tick();

    expect(await rows()).toMatchObject([
      { state: 'running', cpuPercent: 25, diskUsedBytes: null, diskTotalBytes: null },
    ]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});

describe('the cycle', () => {
  it('does not overlap: a slow read makes the next tick wait', async () => {
    let finish = () => {};
    const getStats = vi.fn(
      () =>
        new Promise<ContainerStats | null>((resolve) => {
          finish = () => resolve(stats());
        }),
    );
    const { collector, rows } = setup(getStats);

    const slow = collector.tick();
    await collector.tick();
    expect(getStats).toHaveBeenCalledTimes(1);

    finish();
    await slow;
    expect(await rows()).toHaveLength(1);
  });

  it('takes a sample every 5 s until it is stopped', () => {
    let interval = 0;
    const stopRepeating = vi.fn();
    const collector = createCollector({
      controller: { getStats: () => Promise.resolve(stats()) },
      disk: fakeDisk().disk,
      repository: createMetricsRepository(database.db),
      clock,
      events,
      logger,
      repeat: (task, ms) => {
        expect(task).toBeTypeOf('function');
        interval = ms;
        return stopRepeating;
      },
    });

    collector.start();
    collector.stop();

    expect(interval).toBe(5_000);
    expect(stopRepeating).toHaveBeenCalledTimes(1);
  });
});
