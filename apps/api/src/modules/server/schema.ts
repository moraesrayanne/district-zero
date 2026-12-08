import { SERVER_STATUSES } from '@dz/shared';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// One row only (id 1): what the supervisor saw last, to tell after a restart of the API whether
// the container was started again while the API was away.
export const serverObservations = sqliteTable('server_observations', {
  id: integer().primaryKey(),
  startedAt: integer('started_at', { mode: 'timestamp_ms' }),
  restartCount: integer('restart_count').notNull(),
  lastStatus: text('last_status', { enum: SERVER_STATUSES }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});
