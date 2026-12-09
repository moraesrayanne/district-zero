import { IP_RETENTION_DAYS } from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { type ActivityRepository } from './repository';

export const IP_RETENTION_INTERVAL_MS = 6 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export interface IpRetentionDeps {
  repository: Pick<ActivityRepository, 'purgeIpsBefore'>;
  // The sessions keep the IP of the login too, and the promise to the user covers it.
  sessions: { clearIpsCreatedBefore(cutoff: Date): Promise<number> };
  clock: Clock;
  logger: Pick<Logger, 'info' | 'error'>;
  repeat?: Repeater;
}

export interface IpRetention {
  // Cleans now, so a long stop is caught up at once, and then every 6 hours.
  start(): Promise<void>;
  stop(): void;
  tick(): Promise<void>;
}

// The IP of an action is for investigating a strange access, and it is personal data: after
// IP_RETENTION_DAYS only the author and the action remain. The row is never deleted, and the
// cleanup is not recorded in the activity (it is routine and would fill the timeline).
export function createIpRetention(deps: IpRetentionDeps): IpRetention {
  const { repository, sessions, clock, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  let stopRepeating: (() => void) | null = null;

  async function tick() {
    // The term counts from the date of the action, with the same clock that recorded it. An action
    // of exactly 90 days keeps its IP until the next cycle.
    const cutoff = new Date(clock.now().getTime() - IP_RETENTION_DAYS * DAY_MS);
    try {
      const activities = await repository.purgeIpsBefore(cutoff);
      const sessionIps = await sessions.clearIpsCreatedBefore(cutoff);
      // Only the counts: nothing that says who or when.
      logger.info({ activities, sessions: sessionIps }, 'old IPs wiped');
    } catch (error) {
      logger.error({ err: error }, 'could not wipe the old IPs');
    }
  }

  return {
    async start() {
      if (stopRepeating !== null) return;
      await tick();
      stopRepeating = repeat(tick, IP_RETENTION_INTERVAL_MS);
    },
    stop() {
      stopRepeating?.();
      stopRepeating = null;
    },
    tick,
  };
}
