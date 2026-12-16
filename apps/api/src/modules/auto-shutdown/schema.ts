import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Settings of the dashboard, one row per key. `value` is JSON in text: a row that is not there
// means the default of its key. A general table because the next setting must not need a new
// migration. `updated_by` is a user id (no foreign key, as in the activity); null when the
// system wrote it.
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  updatedBy: integer('updated_by'),
});
