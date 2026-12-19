import { type ContainerStats } from '@dz/shared/controller';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { cpuShare, networkRates, type NetworkCounters } from './calc';
import { type DiskReading, type DiskUsage } from './ports';
import { toMetricSample } from './public-sample';
import { type MetricsRepository, type NewSample } from './repository';

export const SAMPLE_INTERVAL_MS = 5_000;
// The disk changes slowly and the read is not free, so the samples in between repeat the last one.
export const DISK_INTERVAL_MS = 60_000;

export interface CollectorDeps {
  controller: { getStats(): Promise<ContainerStats | null> };
  disk: DiskUsage;
  repository: Pick<MetricsRepository, 'insertSample'>;
  clock: Clock;
  events: Pick<EventBus, 'publish'>;
  logger: Pick<Logger, 'warn' | 'info' | 'error'>;
  repeat?: Repeater;
}

export interface Collector {
  // Takes a sample every 5 s until stop().
  start(): void;
  stop(): void;
  // One sample. A call made while another is under way does nothing: the next one waits.
  tick(): Promise<void>;
}

export function createCollector(deps: CollectorDeps): Collector {
  const { controller, disk, repository, clock, events, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;

  let stopRepeating: (() => void) | null = null;
  let working = false;
  let previous: NetworkCounters | null = null;
  let lastDisk: DiskReading | null = null;
  let diskReadAtMs: number | null = null;
  let controllerFailing = false;

  async function readDisk(nowMs: number): Promise<DiskReading | null> {
    if (diskReadAtMs !== null && nowMs - diskReadAtMs < DISK_INTERVAL_MS) return lastDisk;
    diskReadAtMs = nowMs;
    try {
      lastDisk = await disk.read();
    } catch (error) {
      lastDisk = null;
      logger.warn({ err: error }, 'could not read the disk usage');
    }
    return lastDisk;
  }

  // null: the controller did not answer (it is not the same as a container that is stopped).
  async function readStats(): Promise<ContainerStats | null | undefined> {
    try {
      const stats = await controller.getStats();
      if (controllerFailing) logger.info('the controller answers the metrics again');
      controllerFailing = false;
      return stats;
    } catch (error) {
      if (!controllerFailing) logger.warn({ err: error }, 'could not read the container metrics');
      controllerFailing = true;
      return undefined;
    }
  }

  function sampleOf(
    at: Date,
    stats: ContainerStats | null | undefined,
    diskReading: DiskReading | null,
  ): NewSample {
    const base = {
      at,
      cpuPercent: null,
      memUsedBytes: null,
      memLimitBytes: null,
      netRxBps: null,
      netTxBps: null,
      diskUsedBytes: diskReading?.usedBytes ?? null,
      diskTotalBytes: diskReading?.totalBytes ?? null,
    };
    if (stats === undefined) {
      previous = null;
      return { ...base, state: 'unavailable' };
    }
    if (stats === null) {
      previous = null;
      return { ...base, state: 'stopped' };
    }

    const counters = { atMs: at.getTime(), rx: stats.networkRxBytes, tx: stats.networkTxBytes };
    const rates = networkRates(previous, counters);
    previous = counters;
    return {
      ...base,
      state: 'running',
      cpuPercent: cpuShare(stats),
      memUsedBytes: stats.memoryBytes,
      memLimitBytes: stats.memoryLimitBytes,
      netRxBps: rates.rxBps,
      netTxBps: rates.txBps,
    };
  }

  async function tick() {
    if (working) return;
    working = true;
    try {
      // The date is the API's, not the `observedAt` of the controller (the clocks can differ), and
      // it is taken before the read: the answer of Docker takes a second or two, and that time
      // varies, which would shake the samples between the 5 s steps of the chart.
      const at = clock.now();
      const stats = await readStats();
      const diskReading = await readDisk(at.getTime());
      const sample = sampleOf(at, stats, diskReading);
      await repository.insertSample(sample);
      events.publish({ type: 'metrics.sample', data: toMetricSample(sample) });
    } catch (error) {
      logger.error({ err: error }, 'could not store a metrics sample');
    } finally {
      working = false;
    }
  }

  return {
    start() {
      if (stopRepeating !== null) return;
      stopRepeating = repeat(tick, SAMPLE_INTERVAL_MS);
    },
    stop() {
      stopRepeating?.();
      stopRepeating = null;
    },
    tick,
  };
}
