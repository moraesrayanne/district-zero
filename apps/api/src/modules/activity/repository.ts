import { type ActivityDetails } from '@dz/shared';
import { and, desc, eq, isNotNull, lt, or } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { type ActivityCursor } from './cursor';
import { activity } from './schema';

export interface NewActivity {
  at: Date;
  actorUserId: number | null;
  action: string;
  details: ActivityDetails;
  ip: string | null;
}

// A row as the timeline reads it. The IP is not a column of this type: it is never selected.
export interface TimelineRow {
  id: number;
  at: Date;
  actorUserId: number | null;
  action: string;
  details: unknown;
}

export interface ActivityRepository {
  insert(record: NewActivity): Promise<number>;
  // Newest first, `limit` rows after `after` (the last row of the previous page). Keyset: the
  // position is (at, id), so a row recorded meanwhile never repeats or skips one.
  page(after: ActivityCursor | undefined, limit: number): Promise<TimelineRow[]>;
  // Wipes the IP of the actions before `cutoff`; the rest of the row stays. Returns how many rows
  // lost an IP.
  purgeIpsBefore(cutoff: Date): Promise<number>;
}

export function createActivityRepository(db: Db): ActivityRepository {
  return {
    async insert(record) {
      const [row] = await db.insert(activity).values(record).returning({ id: activity.id });
      if (!row) throw new Error('the activity insert returned no row');
      return row.id;
    },

    async purgeIpsBefore(cutoff) {
      const rows = await db
        .update(activity)
        .set({ ip: null })
        .where(and(isNotNull(activity.ip), lt(activity.at, cutoff)))
        .returning({ id: activity.id });
      return rows.length;
    },

    page(after, limit) {
      return db
        .select({
          id: activity.id,
          at: activity.at,
          actorUserId: activity.actorUserId,
          action: activity.action,
          details: activity.details,
        })
        .from(activity)
        .where(
          after === undefined
            ? undefined
            : or(
                lt(activity.at, new Date(after.at)),
                and(eq(activity.at, new Date(after.at)), lt(activity.id, after.id)),
              ),
        )
        .orderBy(desc(activity.at), desc(activity.id))
        .limit(limit);
    },
  };
}
