import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { MINUTE_MS, type MetricsRepository } from './repository';

// A minute is aggregated a few seconds after it ends, so the last sample of it is already stored.
export const ROLLUP_DELAY_MS = 5_000;
export const ROLLUP_CHECK_MS = 5_000;

export interface RollupDeps {
  repository: Pick<MetricsRepository, 'rollupMinutes' | 'latestRollupStart' | 'oldestSampleAt'>;
  clock: Clock;
  logger: Pick<Logger, 'error'>;
  repeat?: Repeater;
}

export interface Rollup {
  // Catches up with the minutes the last run did not aggregate, then checks every few seconds.
  start(): Promise<void>;
  stop(): void;
  // Aggregates every closed minute that is still missing. start() repeats it; tests call it.
  tick(): Promise<void>;
}

const startOfMinute = (ms: number) => Math.floor(ms / MINUTE_MS) * MINUTE_MS;

export function createRollup(deps: RollupDeps): Rollup {
  const { repository, clock, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;

  // The first minute that is not aggregated yet; null until the first cycle looks at the database.
  let next: number | null = null;
  let working = false;
  let stopRepeating: (() => void) | null = null;

  // The latest row is aggregated again: the API may have stopped in the middle of its minute.
  async function firstPending(): Promise<number | null> {
    const latest = await repository.latestRollupStart();
    if (latest !== null) return latest;
    const oldest = await repository.oldestSampleAt();
    return oldest === null ? null : startOfMinute(oldest);
  }

  async function tick() {
    if (working) return;
    working = true;
    try {
      const closedUntil = startOfMinute(clock.now().getTime() - ROLLUP_DELAY_MS);
      next ??= await firstPending();
      if (next === null || next >= closedUntil) return;
      await repository.rollupMinutes(next, closedUntil);
      next = closedUntil;
    } catch (error) {
      logger.error({ err: error }, 'could not aggregate the metrics of the minute');
    } finally {
      working = false;
    }
  }

  return {
    async start() {
      if (stopRepeating !== null) return;
      await tick();
      stopRepeating = repeat(tick, ROLLUP_CHECK_MS);
    },
    stop() {
      stopRepeating?.();
      stopRepeating = null;
    },
    tick,
  };
}
