import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { ControllerSimulator } from '../../platform/controller-client/simulator';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createCollector, SAMPLE_INTERVAL_MS } from './collector';
import { createMetricsRepository, MINUTE_MS } from './repository';
import { createRollup, ROLLUP_DELAY_MS } from './rollup';
import { metricRollups, metricSamples } from './schema';
import { events, fakeDisk, logger } from './test-support';

let database: TestDatabase;

beforeEach(() => {
  database = createTestDatabase();
});

afterEach(() => {
  database.cleanup();
});

describe('the metrics with the simulator', () => {
  it('has about 12 running samples and one aggregate after a minute', async () => {
    const clock = createFakeClock(new Date('2026-03-04T10:00:00.000Z'));
    const simulator = new ControllerSimulator({ clock });
    const repository = createMetricsRepository(database.db);
    const collector = createCollector({
      controller: simulator,
      disk: fakeDisk().disk,
      repository,
      clock,
      events,
      logger,
    });
    const rollup = createRollup({ repository, clock, logger });
    await simulator.start();

    for (let step = 0; step < MINUTE_MS / SAMPLE_INTERVAL_MS; step += 1) {
      await collector.tick();
      clock.advance(SAMPLE_INTERVAL_MS);
    }
    clock.advance(ROLLUP_DELAY_MS);
    await rollup.tick();

    const samples = await database.db.select().from(metricSamples);
    expect(samples).toHaveLength(12);
    expect(samples.every((row) => row.state === 'running')).toBe(true);
    expect(new Set(samples.map((row) => row.cpuPercent)).size).toBeGreaterThan(1);
    expect(await database.db.select().from(metricRollups)).toMatchObject([
      { samples: 12, runningSamples: 12 },
    ]);
  });

  it('has stopped samples, with the disk and without the cpu, when the server is off', async () => {
    const clock = createFakeClock(new Date('2026-03-04T10:00:00.000Z'));
    const simulator = new ControllerSimulator({ clock });
    const repository = createMetricsRepository(database.db);
    const collector = createCollector({
      controller: simulator,
      disk: fakeDisk().disk,
      repository,
      clock,
      events,
      logger,
    });

    await collector.tick();

    expect(await database.db.select().from(metricSamples)).toMatchObject([
      { state: 'stopped', cpuPercent: null, diskUsedBytes: 40 },
    ]);
  });
});
