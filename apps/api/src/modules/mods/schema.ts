import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const MOD_LOAD_STATUSES = ['loaded', 'not_loaded', 'unchecked'] as const;

// What the log said about each active Mod ID in the last start that reached On. The whole table is
// replaced by each check, so a mod removed since then is gone from the next one.
export const modLoadChecks = sqliteTable('mod_load_checks', {
  modId: text('mod_id').primaryKey(),
  status: text({ enum: MOD_LOAD_STATUSES }).notNull(),
  checkedAt: integer('checked_at', { mode: 'timestamp_ms' }).notNull(),
  // The start of the container that was checked (ISO text), to tell one run from the next.
  runId: text('run_id').notNull(),
});
