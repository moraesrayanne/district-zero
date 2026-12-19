import { ErrorResponse, MetricsCurrentResponse, MetricsHistoryResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app/http';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createHistory } from './history';
import { MINUTE_MS } from './repository';
import { SAMPLES_RETENTION_MS } from './retention';
import { createMetricsRoutes } from './routes';

const SECOND = 1_000;
const NOW = new Date('2026-03-04T10:00:30.000Z');

let database: TestDatabase;
const clock = createFakeClock(NOW);
const apps: { close(): Promise<undefined> }[] = [];

beforeEach(() => {
  database = createTestDatabase();
  clock.set(NOW);
});

afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  database.cleanup();
});

function get(url: string) {
  const app = buildApp({
    routes: [createMetricsRoutes({ history: createHistory(database.db, clock) })],
  });
  apps.push(app);
  return app.inject({ method: 'GET', url });
}

async function history(range: '1h' | '24h' | '7d') {
  const response = await get(`/api/metrics/history?range=${range}`);
  expect(response.statusCode).toBe(200);
  return MetricsHistoryResponse.parse(response.json());
}

interface SampleValues {
  state?: 'running' | 'stopped' | 'unavailable';
  cpu?: number | null;
  mem?: number | null;
  disk?: number | null;
}

function insertSamples(rows: { at: number; values?: SampleValues }[]) {
  const insert = database.client.prepare(
    `INSERT INTO metric_samples (at, state, cpu_percent, mem_used_bytes, mem_limit_bytes,
       net_rx_bps, net_tx_bps, disk_used_bytes, disk_total_bytes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const { at, values = {} } of rows) {
    const { state = 'running', cpu = 10, mem = 1_000, disk = 40 } = values;
    const running = state === 'running';
    insert.run(
      at,
      state,
      running ? cpu : null,
      running ? mem : null,
      running ? 8_000 : null,
      running ? 100 : null,
      running ? 200 : null,
      disk,
      disk === null ? null : 100,
    );
  }
}

interface RollupValues {
  running?: number;
  stopped?: number;
  cpu?: number | null;
  mem?: number | null;
  disk?: number | null;
}

function insertRollups(rows: { bucket: number; values?: RollupValues }[]) {
  const insert = database.client.prepare(
    `INSERT INTO metric_rollups (bucket_start, samples, running_samples, stopped_samples, cpu_avg,
       cpu_max, mem_avg, mem_max, mem_limit, net_rx_avg, net_tx_avg, disk_used, disk_total)
     VALUES (?, 12, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  database.client.exec('BEGIN');
  for (const { bucket, values = {} } of rows) {
    const { running = 12, stopped = 0, cpu = 10, mem = 1_000, disk = 40 } = values;
    const up = running > 0;
    insert.run(
      bucket,
      running,
      stopped,
      up ? cpu : null,
      up ? cpu : null,
      up ? mem : null,
      up ? mem : null,
      up ? 8_000 : null,
      up ? 100 : null,
      up ? 200 : null,
      disk,
      disk === null ? null : 100,
    );
  }
  database.client.exec('COMMIT');
}

const minutes = (from: number, to: number) =>
  Array.from({ length: (to - from) / MINUTE_MS }, (_, index) => from + index * MINUTE_MS);

describe('GET /api/metrics/history?range=1h', () => {
  it('has 720 points of 5 s, the last one holding the current instant', async () => {
    const result = await history('1h');

    expect(result.range).toBe('1h');
    expect(result.stepSeconds).toBe(5);
    expect(result.at).toHaveLength(720);
    expect(result.to).toBe('2026-03-04T10:00:35.000Z');
    expect(result.from).toBe('2026-03-04T09:00:35.000Z');
    expect(result.at[0]).toBe(Date.parse(result.from));
    expect(result.at.at(-1)).toBe(Date.parse(result.to) - 5 * SECOND);
  });

  it('puts the samples in their points, with the unit of the contract', async () => {
    const from = Date.parse('2026-03-04T09:00:35.000Z');
    insertSamples([
      { at: from + 700 * 5 * SECOND, values: { cpu: 20.04, mem: 2_000 } },
      { at: from + 701 * 5 * SECOND + 1_000, values: { cpu: 40, mem: 4_000 } },
      { at: from + 701 * 5 * SECOND + 3_000, values: { cpu: 60, mem: 6_000 } },
    ]);

    const result = await history('1h');

    expect(result.cpu[700]).toBe(20);
    expect(result.memUsed[700]).toBe(2_000);
    expect(result.memLimit[700]).toBe(8_000);
    expect(result.netRx[700]).toBe(100);
    expect(result.netTx[700]).toBe(200);
    expect(result.diskUsed[700]).toBe(40);
    expect(result.diskTotal[700]).toBe(100);
    expect(result.cpu[701]).toBe(50);
    expect(result.memUsed[701]).toBe(5_000);
    expect(result.cpu[699]).toBeNull();
  });

  it('is still served by the samples: their retention covers the whole hour', () => {
    expect(SAMPLES_RETENTION_MS).toBeGreaterThanOrEqual(60 * MINUTE_MS);
  });
});

describe('GET /api/metrics/history?range=24h', () => {
  it('has 720 points of 2 minutes, aligned to the step', async () => {
    const result = await history('24h');

    expect(result.stepSeconds).toBe(120);
    expect(result.at).toHaveLength(720);
    expect(result.to).toBe('2026-03-04T10:02:00.000Z');
    expect(result.from).toBe('2026-03-03T10:02:00.000Z');
    expect(result.at.every((at) => at % (120 * SECOND) === 0)).toBe(true);
  });

  it('averages the minutes of a point weighted by their running samples', async () => {
    const point = Date.parse('2026-03-04T08:00:00.000Z');
    insertRollups([
      { bucket: point, values: { running: 12, cpu: 10, mem: 1_000 } },
      { bucket: point + MINUTE_MS, values: { running: 6, cpu: 40, mem: 4_000 } },
    ]);

    const result = await history('24h');
    const index = result.at.indexOf(point);

    expect(result.cpu[index]).toBe(20);
    expect(result.memUsed[index]).toBe(2_000);
    expect(result.memLimit[index]).toBe(8_000);
    expect(result.diskUsed[index]).toBe(40);
  });

  it('shows the server off from 03:00 to 03:20 as a gap with its reason', async () => {
    const windowStart = Date.parse('2026-03-03T10:02:00.000Z');
    const lastClosed = Date.parse('2026-03-04T10:00:00.000Z');
    const off = Date.parse('2026-03-04T03:00:00.000Z');
    insertRollups(
      minutes(windowStart, lastClosed).map((bucket) => ({
        bucket,
        values:
          bucket >= off && bucket < off + 20 * MINUTE_MS ? { running: 0, stopped: 12 } : undefined,
      })),
    );

    const result = await history('24h');

    expect(result.gaps).toEqual([
      { from: '2026-03-04T03:00:00.000Z', to: '2026-03-04T03:20:00.000Z', reason: 'server_off' },
    ]);
    const index = result.at.indexOf(off);
    expect(result.cpu[index]).toBeNull();
    expect(result.cpu[index - 1]).toBe(10);
    // The disk goes on while the server is off.
    expect(result.diskUsed[index]).toBe(40);
  });

  it('labels a period without samples as no data, and joins the points that follow', async () => {
    const windowStart = Date.parse('2026-03-03T10:02:00.000Z');
    const lastClosed = Date.parse('2026-03-04T10:00:00.000Z');
    const missingFrom = Date.parse('2026-03-04T05:00:00.000Z');
    const missingTo = Date.parse('2026-03-04T05:30:00.000Z');
    const unavailableTo = Date.parse('2026-03-04T05:40:00.000Z');
    insertRollups(
      minutes(windowStart, lastClosed).flatMap((bucket) => {
        if (bucket >= missingFrom && bucket < missingTo) return [];
        // Minutes in which the controller did not answer: no running and no stopped sample.
        if (bucket >= missingTo && bucket < unavailableTo)
          return [{ bucket, values: { running: 0, stopped: 0, disk: null } }];
        return [{ bucket }];
      }),
    );

    const result = await history('24h');

    expect(result.gaps).toEqual([
      { from: '2026-03-04T05:00:00.000Z', to: '2026-03-04T05:40:00.000Z', reason: 'no_data' },
    ]);
  });

  it('does not make a gap of a minute with the server on and off', async () => {
    const point = Date.parse('2026-03-04T08:00:00.000Z');
    insertRollups([
      { bucket: point, values: { running: 3, stopped: 9, cpu: 30 } },
      { bucket: point + MINUTE_MS, values: { running: 0, stopped: 12 } },
    ]);

    const result = await history('24h');
    const index = result.at.indexOf(point);

    expect(result.cpu[index]).toBe(30);
    expect(result.gaps.some((gap) => Date.parse(gap.from) === point)).toBe(false);
  });
});

describe('GET /api/metrics/history?range=7d', () => {
  it('has 672 points of 15 minutes', async () => {
    const result = await history('7d');

    expect(result.stepSeconds).toBe(900);
    expect(result.at).toHaveLength(672);
    expect(result.to).toBe('2026-03-04T10:15:00.000Z');
    expect(result.from).toBe('2026-02-25T10:15:00.000Z');
  });

  it('answers in under 100 ms with 30 days of aggregates', async () => {
    const end = Date.parse('2026-03-04T10:00:00.000Z');
    insertRollups(minutes(end - 30 * 24 * 60 * MINUTE_MS, end).map((bucket) => ({ bucket })));

    const started = performance.now();
    const response = await get('/api/metrics/history?range=7d');
    const took = performance.now() - started;

    expect(response.statusCode).toBe(200);
    expect(
      MetricsHistoryResponse.parse(response.json()).cpu.filter((cpu) => cpu === 10),
    ).toHaveLength(671);
    expect(took).toBeLessThan(100);
  });
});

describe('an empty database', () => {
  it('has every series null and a single gap over the whole window', async () => {
    for (const range of ['1h', '24h', '7d'] as const) {
      const result = await history(range);

      expect(result.cpu.every((value) => value === null)).toBe(true);
      expect(result.diskUsed.every((value) => value === null)).toBe(true);
      expect(result.gaps).toEqual([{ from: result.from, to: result.to, reason: 'no_data' }]);
    }
  });
});

describe('the request', () => {
  it('refuses a range that is not in the list, in the standard format', async () => {
    const response = await get('/api/metrics/history?range=30d');

    expect(response.statusCode).toBe(400);
    expect(ErrorResponse.parse(response.json()).code).toBe('VALIDATION_ERROR');
  });

  it('refuses a request with no range', async () => {
    expect((await get('/api/metrics/history')).statusCode).toBe(400);
  });

  it('is never kept by a cache', async () => {
    const history = await get('/api/metrics/history?range=1h');
    const current = await get('/api/metrics/current');

    expect(history.headers['cache-control']).toBe('no-store');
    expect(current.headers['cache-control']).toBe('no-store');
  });
});

describe('GET /api/metrics/current', () => {
  it('answers the latest sample when it is recent', async () => {
    insertSamples([
      { at: NOW.getTime() - 30 * SECOND },
      { at: NOW.getTime() - 4 * SECOND, values: { cpu: 55 } },
    ]);

    const response = await get('/api/metrics/current');

    expect(MetricsCurrentResponse.parse(response.json())).toEqual({
      sample: {
        at: '2026-03-04T10:00:26.000Z',
        state: 'running',
        cpu: 55,
        memUsed: 1_000,
        memLimit: 8_000,
        netRx: 100,
        netTx: 200,
        diskUsed: 40,
        diskTotal: 100,
      },
    });
  });

  it('answers null when the latest sample is 20 s old', async () => {
    insertSamples([{ at: NOW.getTime() - 20 * SECOND }]);

    const response = await get('/api/metrics/current');

    expect(response.json()).toEqual({ sample: null });
  });

  it('answers null with no samples at all', async () => {
    const response = await get('/api/metrics/current');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ sample: null });
  });

  it('answers a stopped server as it is', async () => {
    insertSamples([{ at: NOW.getTime() - SECOND, values: { state: 'stopped' } }]);

    const response = await get('/api/metrics/current');

    expect(response.json()).toMatchObject({
      sample: { state: 'stopped', cpu: null, diskUsed: 40 },
    });
  });
});

describe('the gaps of the 1 h chart', () => {
  it('labels the stopped samples as server off and the missing ones as no data', async () => {
    const from = Date.parse('2026-03-04T09:00:35.000Z');
    insertSamples([
      ...Array.from({ length: 10 }, (_, index) => ({ at: from + (600 + index) * 5 * SECOND })),
      ...Array.from({ length: 10 }, (_, index) => ({
        at: from + (610 + index) * 5 * SECOND,
        values: { state: 'stopped' as const },
      })),
      ...Array.from({ length: 5 }, (_, index) => ({ at: from + (620 + index) * 5 * SECOND })),
    ]);

    const result = await history('1h');

    expect(result.gaps).toEqual([
      { from: result.from, to: new Date(from + 600 * 5 * SECOND).toISOString(), reason: 'no_data' },
      {
        from: new Date(from + 610 * 5 * SECOND).toISOString(),
        to: new Date(from + 620 * 5 * SECOND).toISOString(),
        reason: 'server_off',
      },
      {
        from: new Date(from + 625 * 5 * SECOND).toISOString(),
        to: result.to,
        reason: 'no_data',
      },
    ]);
  });
});
