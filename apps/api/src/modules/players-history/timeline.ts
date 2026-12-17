import { PLAYER_HISTORY_RETENTION_DAYS, type PlayerHistoryPage } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { decodeCursor, encodeCursor } from './cursor';
import { type PlayerSessionsRepository } from './repository';

const DAY_MS = 24 * 60 * 60_000;

export interface PlayerHistoryTimelineDeps {
  sessions: Pick<PlayerSessionsRepository, 'list'>;
  clock: Clock;
}

export interface PlayerHistoryTimeline {
  // Throws a VALIDATION_ERROR for a cursor that this API did not make.
  list(query: { days: number; cursor?: string; limit: number }): Promise<PlayerHistoryPage>;
}

// The reading side of the history: the visits that began in the last `days` days, newest first,
// and the ones still open whatever their age. Only the name and the two times leave here.
export function createPlayerHistoryTimeline(
  deps: PlayerHistoryTimelineDeps,
): PlayerHistoryTimeline {
  const { sessions, clock } = deps;

  return {
    async list({ days, cursor, limit }) {
      const before = cursor === undefined ? undefined : decodeCursor(cursor);
      if (cursor !== undefined && before === undefined) {
        throw new AppError('VALIDATION_ERROR', 'Invalid cursor');
      }
      const now = clock.now();
      const windowDays = Math.min(days, PLAYER_HISTORY_RETENTION_DAYS);
      const since = new Date(now.getTime() - windowDays * DAY_MS);

      // One more than asked: its presence says there is a next page.
      const rows = await sessions.list({ since, before, limit: limit + 1 });
      const page = rows.slice(0, limit);
      const last = page.at(-1);

      return {
        items: page.map((row) => ({
          name: row.name,
          joinedAt: row.joinedAt.toISOString(),
          leftAt: row.leftAt?.toISOString() ?? null,
        })),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor({ at: last.joinedAt.getTime(), id: last.id })
            : null,
        serverNow: now.toISOString(),
        retentionDays: PLAYER_HISTORY_RETENTION_DAYS,
      };
    },
  };
}
