import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Who marked a failure of the backup as seen. The key of the occurrence is the primary key: two
// people marking at the same time leave one row, and a new failure has another key, so an old row
// never hides it. No foreign key to users, as in the activity.
export const alertAcks = sqliteTable('alert_acks', {
  alertId: text('alert_id').primaryKey(),
  userId: integer('user_id').notNull(),
  ackedAt: integer('acked_at', { mode: 'timestamp_ms' }).notNull(),
});
