import {
  ActivityAction,
  ActivityDetails,
  type ActivityAuthor,
  type ActivityPage,
} from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type Logger } from '../../platform/logger';
import { decodeCursor, encodeCursor } from './cursor';
import { type ActivityRepository, type TimelineRow } from './repository';

// What the timeline asks of the users module: only its service, as the ADR-0002 says.
export interface UserNames {
  usernamesOf(ids: readonly number[]): Promise<Map<number, string>>;
}

export interface ActivityTimeline {
  // Throws a VALIDATION_ERROR for a cursor that this API did not make.
  list(query: { cursor?: string; limit: number }): Promise<ActivityPage>;
}

export interface ActivityTimelineDeps {
  repository: ActivityRepository;
  users: UserNames;
  logger: Pick<Logger, 'warn'>;
}

function authorOf(row: TimelineRow, names: Map<number, string>): ActivityAuthor {
  if (row.actorUserId === null) return { kind: 'system' };
  const name = names.get(row.actorUserId);
  return name === undefined
    ? { kind: 'unknown', id: row.actorUserId }
    : { kind: 'user', id: row.actorUserId, name };
}

export function createActivityTimeline({
  repository,
  users,
  logger,
}: ActivityTimelineDeps): ActivityTimeline {
  return {
    async list({ cursor, limit }) {
      const after = cursor === undefined ? undefined : decodeCursor(cursor);
      if (cursor !== undefined && after === undefined) {
        throw new AppError('VALIDATION_ERROR', 'Invalid cursor');
      }

      // One more than asked: that is how it is known there is a next page, even when this one is full.
      const rows = await repository.page(after, limit + 1);
      const pageRows = rows.slice(0, limit);
      const last = pageRows.at(-1);
      const nextCursor =
        rows.length > limit && last ? encodeCursor({ at: last.at.getTime(), id: last.id }) : null;

      const ids = pageRows.flatMap((row) => (row.actorUserId === null ? [] : [row.actorUserId]));
      const names = await users.usernamesOf(ids);

      const items = pageRows.flatMap((row) => {
        const action = ActivityAction.safeParse(row.action);
        if (!action.success) {
          logger.warn({ id: row.id, action: row.action }, 'skipped an activity of an unknown type');
          return [];
        }
        // A type whose details changed shape after this row was written: the row stays, empty.
        const details = ActivityDetails.safeParse(row.details);
        if (!details.success) {
          logger.warn({ id: row.id, action: row.action }, 'the details of an activity are invalid');
        }
        return [
          {
            id: row.id,
            at: row.at.toISOString(),
            author: authorOf(row, names),
            action: action.data,
            details: details.success ? details.data : {},
          },
        ];
      });

      return { items, nextCursor };
    },
  };
}
