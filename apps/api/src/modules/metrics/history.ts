import {
  type GapReason,
  type MetricSample,
  type MetricsGap,
  type MetricsHistoryResponse,
  type MetricsRange,
} from '@dz/shared';
import { desc } from 'drizzle-orm';
import { type Clock } from '../../platform/clock';
import { type Db } from '../../platform/db';
import { SAMPLE_INTERVAL_MS } from './collector';
import { toMetricSample } from './public-sample';
import { MINUTE_MS } from './repository';
import { ROLLUP_CHECK_MS, ROLLUP_DELAY_MS } from './rollup';
import { metricSamples } from './schema';

// A sample older than this is not "the current one": the API was off or the collector is stuck.
export const CURRENT_MAX_AGE_MS = 15_000;

// The steps keep every series under ~720 points, so the chart stays light on a phone.
const RANGES = {
  '1h': { durationMs: 60 * MINUTE_MS, stepMs: SAMPLE_INTERVAL_MS, source: 'samples' },
  '24h': { durationMs: 24 * 60 * MINUTE_MS, stepMs: 2 * MINUTE_MS, source: 'rollups' },
  '7d': { durationMs: 7 * 24 * 60 * MINUTE_MS, stepMs: 15 * MINUTE_MS, source: 'rollups' },
} as const satisfies Record<MetricsRange, unknown>;

export interface History {
  current(): MetricSample | null;
  history(range: MetricsRange): MetricsHistoryResponse;
}

// One row per point that has at least one sample.
interface PointRow {
  index: number;
  total: number;
  running: number;
  stopped: number;
  cpu: number | null;
  memUsed: number | null;
  memLimit: number | null;
  netRx: number | null;
  netTx: number | null;
  diskUsed: number | null;
  diskTotal: number | null;
}

const number = (value: unknown): number | null => (typeof value === 'number' ? value : null);

// Only the running samples count for the container; the disk is the last value of the point.
// The numbers in the text are the window, made by this module and never typed by a client.
function samplesSql(from: number, to: number, step: number): string {
  const index = `((s.at - ${from}) / ${step})`;
  const running = (column: string) => `CASE WHEN s.state = 'running' THEN s.${column} END`;
  const lastDisk = (column: string) => `(SELECT d.${column} FROM metric_samples d
      WHERE d.at >= ${from} + ${index} * ${step} AND d.at < ${from} + (${index} + 1) * ${step}
        AND d.${column} IS NOT NULL
      ORDER BY d.at DESC LIMIT 1)`;
  return `SELECT ${index} AS idx, COUNT(*) AS total, SUM(s.state = 'running') AS running,
    SUM(s.state = 'stopped') AS stopped,
    AVG(${running('cpu_percent')}) AS cpu, AVG(${running('mem_used_bytes')}) AS mem_used,
    MAX(${running('mem_limit_bytes')}) AS mem_limit, AVG(${running('net_rx_bps')}) AS net_rx,
    AVG(${running('net_tx_bps')}) AS net_tx, ${lastDisk('disk_used_bytes')} AS disk_used,
    ${lastDisk('disk_total_bytes')} AS disk_total
  FROM metric_samples s WHERE s.at >= ${from} AND s.at < ${to} GROUP BY idx`;
}

// The average of the averages of the minutes, weighted by how many samples each one had.
function rollupsSql(from: number, to: number, step: number): string {
  const index = `((r.bucket_start - ${from}) / ${step})`;
  const weighted = (column: string) =>
    `SUM(r.${column} * r.running_samples) /
      SUM(CASE WHEN r.${column} IS NOT NULL THEN r.running_samples END)`;
  const lastDisk = (column: string) => `(SELECT d.${column} FROM metric_rollups d
      WHERE d.bucket_start >= ${from} + ${index} * ${step}
        AND d.bucket_start < ${from} + (${index} + 1) * ${step} AND d.${column} IS NOT NULL
      ORDER BY d.bucket_start DESC LIMIT 1)`;
  return `SELECT ${index} AS idx, SUM(r.samples) AS total, SUM(r.running_samples) AS running,
    SUM(r.stopped_samples) AS stopped,
    ${weighted('cpu_avg')} AS cpu, ${weighted('mem_avg')} AS mem_used,
    MAX(r.mem_limit) AS mem_limit, ${weighted('net_rx_avg')} AS net_rx,
    ${weighted('net_tx_avg')} AS net_tx, ${lastDisk('disk_used')} AS disk_used,
    ${lastDisk('disk_total')} AS disk_total
  FROM metric_rollups r WHERE r.bucket_start >= ${from} AND r.bucket_start < ${to} GROUP BY idx`;
}

type PointKind = 'value' | 'pending' | GapReason;

// A point with running samples has its values. Without them it is a gap, unless it is so recent
// that its samples (or the aggregate of its minute) have not been written yet.
function kindOf(row: PointRow | undefined, pending: boolean): PointKind {
  if (row !== undefined && row.running > 0) return 'value';
  if (row === undefined) return pending ? 'pending' : 'no_data';
  return row.stopped === row.total ? 'server_off' : 'no_data';
}

export function createHistory(db: Db, clock: Clock): History {
  const { $client: client } = db;

  function current() {
    const [row] = db.select().from(metricSamples).orderBy(desc(metricSamples.at)).limit(1).all();
    if (!row) return null;
    if (clock.now().getTime() - row.at.getTime() > CURRENT_MAX_AGE_MS) return null;
    return toMetricSample(row);
  }

  function readRows(source: 'samples' | 'rollups', from: number, to: number, step: number) {
    const sql = source === 'samples' ? samplesSql(from, to, step) : rollupsSql(from, to, step);
    const rows = new Map<number, PointRow>();
    for (const raw of client.prepare(sql).all()) {
      const index = number(raw.idx);
      if (index === null) continue;
      rows.set(index, {
        index,
        total: number(raw.total) ?? 0,
        running: number(raw.running) ?? 0,
        stopped: number(raw.stopped) ?? 0,
        cpu: number(raw.cpu),
        memUsed: number(raw.mem_used),
        memLimit: number(raw.mem_limit),
        netRx: number(raw.net_rx),
        netTx: number(raw.net_tx),
        diskUsed: number(raw.disk_used),
        diskTotal: number(raw.disk_total),
      });
    }
    return rows;
  }

  function history(range: MetricsRange): MetricsHistoryResponse {
    const { durationMs, stepMs, source } = RANGES[range];
    const nowMs = clock.now().getTime();
    // The window ends with the point that holds "now", which is still filling up.
    const to = (Math.floor(nowMs / stepMs) + 1) * stepMs;
    const from = to - durationMs;
    const rows = readRows(source, from, to, stepMs);
    const pendingFrom =
      source === 'samples'
        ? nowMs - 2 * SAMPLE_INTERVAL_MS
        : Math.floor((nowMs - ROLLUP_DELAY_MS - ROLLUP_CHECK_MS) / MINUTE_MS) * MINUTE_MS;

    const points = durationMs / stepMs;
    const result: MetricsHistoryResponse = {
      range,
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      stepSeconds: stepMs / 1000,
      at: [],
      cpu: [],
      memUsed: [],
      memLimit: [],
      netRx: [],
      netTx: [],
      diskUsed: [],
      diskTotal: [],
      gaps: [],
    };

    let open: { reason: GapReason; firstIndex: number } | null = null;
    const closeGap = (endIndex: number) => {
      if (open === null) return;
      const gap: MetricsGap = {
        from: new Date(from + open.firstIndex * stepMs).toISOString(),
        to: new Date(from + endIndex * stepMs).toISOString(),
        reason: open.reason,
      };
      result.gaps.push(gap);
      open = null;
    };

    for (let index = 0; index < points; index += 1) {
      const start = from + index * stepMs;
      const row = rows.get(index);
      const kind = kindOf(row, start >= pendingFrom);
      const hasValues = kind === 'value';

      result.at.push(start);
      result.cpu.push(hasValues ? round(row?.cpu ?? null, 1) : null);
      result.memUsed.push(hasValues ? round(row?.memUsed ?? null, 0) : null);
      result.memLimit.push(hasValues ? (row?.memLimit ?? null) : null);
      result.netRx.push(hasValues ? round(row?.netRx ?? null, 0) : null);
      result.netTx.push(hasValues ? round(row?.netTx ?? null, 0) : null);
      result.diskUsed.push(row?.diskUsed ?? null);
      result.diskTotal.push(row?.diskTotal ?? null);

      // A point still being filled continues the gap before it, and is not a gap by itself.
      if (kind === 'pending') continue;
      if (kind === 'value') {
        closeGap(index);
        continue;
      }
      if (open !== null && open.reason !== kind) closeGap(index);
      open ??= { reason: kind, firstIndex: index };
    }
    closeGap(points);
    return result;
  }

  return { current, history };
}

function round(value: number | null, decimals: number): number | null {
  if (value === null) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
