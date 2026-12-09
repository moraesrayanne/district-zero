import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { type MetricsRepository } from './repository';

// The raw samples feed the 1 h chart and the last minutes of the history; everything longer is
// read from the per-minute rows, which cover the 7 days of the longest chart with room to spare.
export const SAMPLES_RETENTION_MS = 24 * 60 * 60_000;
export const ROLLUPS_RETENTION_MS = 30 * 24 * 60 * 60_000;
export const RETENTION_INTERVAL_MS = 60 * 60_000;
// Small batches keep the database free for the writes of the collector between them.
export const DELETE_BATCH = 5_000;

export interface RetentionDeps {
  repository: Pick<MetricsRepository, 'deleteSamplesBefore' | 'deleteRollupsBefore'>;
  clock: Clock;
  logger: Pick<Logger, 'error'>;
  repeat?: Repeater;
}

export interface Retention {
  // Cleans now, then once an hour.
  start(): Promise<void>;
  stop(): void;
  tick(): Promise<void>;
}

async function deleteInBatches(deleteBatch: () => Promise<number>) {
  let deleted: number;
  do {
    deleted = await deleteBatch();
  } while (deleted === DELETE_BATCH);
}

export function createRetention(deps: RetentionDeps): Retention {
  const { repository, clock, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  let stopRepeating: (() => void) | null = null;

  async function tick() {
    const nowMs = clock.now().getTime();
    const samplesCutoff = new Date(nowMs - SAMPLES_RETENTION_MS);
    const rollupsCutoff = new Date(nowMs - ROLLUPS_RETENTION_MS);
    try {
      await deleteInBatches(() => repository.deleteSamplesBefore(samplesCutoff, DELETE_BATCH));
      await deleteInBatches(() => repository.deleteRollupsBefore(rollupsCutoff, DELETE_BATCH));
    } catch (error) {
      logger.error({ err: error }, 'could not delete the old metrics');
    }
  }

  return {
    async start() {
      if (stopRepeating !== null) return;
      await tick();
      stopRepeating = repeat(tick, RETENTION_INTERVAL_MS);
    },
    stop() {
      stopRepeating?.();
      stopRepeating = null;
    },
    tick,
  };
}
