import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const BACKUP_RUN_STATUSES = ['running', 'ok', 'failed', 'missed'] as const;

// The occurrences of the backup the API observed, one row per key (`run:<startedAt>`,
// `missed:<date>`, `invalid:<modified at>`), so a failure is recorded once even if the API restarts.
export const backupRuns = sqliteTable('backup_runs', {
  key: text().primaryKey(),
  status: text({ enum: BACKUP_RUN_STATUSES }).notNull(),
  reason: text(),
  startedAt: integer('started_at', { mode: 'timestamp_ms' }),
  finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
  observedAt: integer('observed_at', { mode: 'timestamp_ms' }).notNull(),
});
