import { PLAYER_HISTORY_RETENTION_DAYS } from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { type PlayerSessionsRepository } from './repository';

export const PLAYER_HISTORY_INTERVAL_MS = 24 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export interface PlayerHistoryRetentionDeps {
  repository: Pick<PlayerSessionsRepository, 'purgeBefore'>;
  clock: Clock;
  logger: Pick<Logger, 'info' | 'error'>;
  repeat?: Repeater;
}

export interface PlayerHistoryRetention {
  // Cleans now, so a long stop is caught up at once, and then once a day.
  start(): Promise<void>;
  stop(): void;
  tick(): Promise<void>;
}

// The name of a player is personal data of someone else, and the backup of the database carries
// it: a visit is deleted (not anonymized) once it is older than PLAYER_HISTORY_RETENTION_DAYS.
export function createPlayerHistoryRetention(
  deps: PlayerHistoryRetentionDeps,
): PlayerHistoryRetention {
  const { repository, clock, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  let stopRepeating: (() => void) | null = null;

  async function tick() {
    // A visit of exactly 90 days stays until the next cycle.
    const cutoff = new Date(clock.now().getTime() - PLAYER_HISTORY_RETENTION_DAYS * DAY_MS);
    try {
      const deleted = await repository.purgeBefore(cutoff);
      // Only the count: nothing that says who or when.
      logger.info({ deleted }, 'old player history deleted');
    } catch (error) {
      logger.error({ err: error }, 'could not delete the old player history');
    }
  }

  return {
    async start() {
      if (stopRepeating !== null) return;
      await tick();
      stopRepeating = repeat(tick, PLAYER_HISTORY_INTERVAL_MS);
    },
    stop() {
      stopRepeating?.();
      stopRepeating = null;
    },
    tick,
  };
}
