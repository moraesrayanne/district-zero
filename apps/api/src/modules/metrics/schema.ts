import { type MetricSampleState } from '@dz/shared';
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export type SampleState = MetricSampleState;

// One row every 5 s. Only numbers and the state: no container name, path or Docker id.
export const metricSamples = sqliteTable(
  'metric_samples',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    at: integer({ mode: 'timestamp_ms' }).notNull(),
    state: text().$type<SampleState>().notNull(),
    // 0 to 100 of the total of the cores.
    cpuPercent: real('cpu_percent'),
    memUsedBytes: integer('mem_used_bytes'),
    memLimitBytes: integer('mem_limit_bytes'),
    netRxBps: integer('net_rx_bps'),
    netTxBps: integer('net_tx_bps'),
    diskUsedBytes: integer('disk_used_bytes'),
    diskTotalBytes: integer('disk_total_bytes'),
  },
  (table) => [index('metric_samples_at_idx').on(table.at)],
);

// One row per minute. Averages and maximums only count the `running` samples; the disk is the
// last value of the minute.
export const metricRollups = sqliteTable('metric_rollups', {
  bucketStart: integer('bucket_start', { mode: 'timestamp_ms' }).primaryKey(),
  samples: integer().notNull(),
  runningSamples: integer('running_samples').notNull(),
  // With `samples` and `running_samples` it tells a minute of a stopped server from one with no
  // answer from the controller (the history labels them differently).
  stoppedSamples: integer('stopped_samples').notNull().default(0),
  cpuAvg: real('cpu_avg'),
  cpuMax: real('cpu_max'),
  memAvg: real('mem_avg'),
  memMax: integer('mem_max'),
  memLimit: integer('mem_limit'),
  netRxAvg: real('net_rx_avg'),
  netTxAvg: real('net_tx_avg'),
  diskUsed: integer('disk_used'),
  diskTotal: integer('disk_total'),
});
