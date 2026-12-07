import { type ActivityDetails } from '@dz/shared';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const activity = sqliteTable(
  'activity',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    at: integer({ mode: 'timestamp_ms' }).notNull(),
    // NULL is the System. No foreign key: users only appears in E3-02, SQLite cannot add one to a
    // table that already exists, and a user is never deleted.
    actorUserId: integer('actor_user_id'),
    action: text().notNull(),
    details: text({ mode: 'json' }).$type<ActivityDetails>().notNull(),
    // Kept for 90 days (E10-02), never returned by the API nor sent on the event stream.
    ip: text(),
  },
  (table) => [index('activity_at_idx').on(table.at)],
);
