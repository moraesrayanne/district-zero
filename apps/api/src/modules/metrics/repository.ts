import { inArray, lt, max, min } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { metricRollups, metricSamples, type SampleState } from './schema';

export const MINUTE_MS = 60_000;

export interface NewSample {
  at: Date;
  state: SampleState;
  cpuPercent: number | null;
  memUsedBytes: number | null;
  memLimitBytes: number | null;
  netRxBps: number | null;
  netTxBps: number | null;
  diskUsedBytes: number | null;
  diskTotalBytes: number | null;
}

export interface MetricsRepository {
  insertSample(sample: NewSample): Promise<void>;
  // Aggregates the minutes in [fromMs, toMs) that have samples. Safe to repeat: a minute that
  // already has its row is rewritten with the same values.
  rollupMinutes(fromMs: number, toMs: number): Promise<void>;
  latestRollupStart(): Promise<number | null>;
  oldestSampleAt(): Promise<number | null>;
  // Both return how many rows they deleted, at most `limit`.
  deleteSamplesBefore(cutoff: Date, limit: number): Promise<number>;
  deleteRollupsBefore(cutoff: Date, limit: number): Promise<number>;
}

// A minute is `at / 60000` in integer arithmetic: the column holds whole milliseconds.
const bucketOf = (column: string) => `(${column} / ${MINUTE_MS}) * ${MINUTE_MS}`;

const running = (column: string) => `CASE WHEN state = 'running' THEN ${column} END`;

const ROLLUP_SQL = `
INSERT INTO metric_rollups (
  bucket_start, samples, running_samples, stopped_samples, cpu_avg, cpu_max, mem_avg, mem_max, mem_limit,
  net_rx_avg, net_tx_avg, disk_used, disk_total
)
SELECT
  ${bucketOf('s.at')},
  COUNT(*),
  SUM(s.state = 'running'),
  SUM(s.state = 'stopped'),
  AVG(${running('s.cpu_percent')}),
  MAX(${running('s.cpu_percent')}),
  AVG(${running('s.mem_used_bytes')}),
  MAX(${running('s.mem_used_bytes')}),
  MAX(${running('s.mem_limit_bytes')}),
  AVG(${running('s.net_rx_bps')}),
  AVG(${running('s.net_tx_bps')}),
  (SELECT d.disk_used_bytes FROM metric_samples d
    WHERE d.at >= ${bucketOf('s.at')} AND d.at < ${bucketOf('s.at')} + ${MINUTE_MS}
      AND d.disk_used_bytes IS NOT NULL
    ORDER BY d.at DESC LIMIT 1),
  (SELECT d.disk_total_bytes FROM metric_samples d
    WHERE d.at >= ${bucketOf('s.at')} AND d.at < ${bucketOf('s.at')} + ${MINUTE_MS}
      AND d.disk_total_bytes IS NOT NULL
    ORDER BY d.at DESC LIMIT 1)
FROM metric_samples s
WHERE s.at >= ? AND s.at < ?
GROUP BY ${bucketOf('s.at')}
ON CONFLICT (bucket_start) DO UPDATE SET
  samples = excluded.samples,
  running_samples = excluded.running_samples,
  stopped_samples = excluded.stopped_samples,
  cpu_avg = excluded.cpu_avg,
  cpu_max = excluded.cpu_max,
  mem_avg = excluded.mem_avg,
  mem_max = excluded.mem_max,
  mem_limit = excluded.mem_limit,
  net_rx_avg = excluded.net_rx_avg,
  net_tx_avg = excluded.net_tx_avg,
  disk_used = excluded.disk_used,
  disk_total = excluded.disk_total
`;

export function createMetricsRepository(db: Db): MetricsRepository {
  return {
    async insertSample(sample) {
      await db.insert(metricSamples).values(sample);
    },

    rollupMinutes(fromMs, toMs) {
      // The driver is synchronous, so this runs to the end before anything else of the process.
      db.$client.prepare(ROLLUP_SQL).run(fromMs, toMs);
      return Promise.resolve();
    },

    async latestRollupStart() {
      const [row] = await db.select({ at: max(metricRollups.bucketStart) }).from(metricRollups);
      return row?.at?.getTime() ?? null;
    },

    async oldestSampleAt() {
      const [row] = await db.select({ at: min(metricSamples.at) }).from(metricSamples);
      return row?.at?.getTime() ?? null;
    },

    async deleteSamplesBefore(cutoff, limit) {
      const old = db
        .select({ id: metricSamples.id })
        .from(metricSamples)
        .where(lt(metricSamples.at, cutoff))
        .limit(limit);
      const deleted = await db
        .delete(metricSamples)
        .where(inArray(metricSamples.id, old))
        .returning({ id: metricSamples.id });
      return deleted.length;
    },

    async deleteRollupsBefore(cutoff, limit) {
      const old = db
        .select({ bucketStart: metricRollups.bucketStart })
        .from(metricRollups)
        .where(lt(metricRollups.bucketStart, cutoff))
        .limit(limit);
      const deleted = await db
        .delete(metricRollups)
        .where(inArray(metricRollups.bucketStart, old))
        .returning({ bucketStart: metricRollups.bucketStart });
      return deleted.length;
    },
  };
}
