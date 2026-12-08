import { OPERATION_KINDS, SERVER_STATUSES, START_FAILURE_REASONS } from '@dz/shared';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// One row only (id 1): what the supervisor saw last, to tell after a restart of the API whether
// the container was started again while the API was away.
export const serverObservations = sqliteTable('server_observations', {
  id: integer().primaryKey(),
  startedAt: integer('started_at', { mode: 'timestamp_ms' }),
  restartCount: integer('restart_count').notNull(),
  lastStatus: text('last_status', { enum: SERVER_STATUSES }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  // The moment of the SERVER STARTED of the run in the container, so a restart of the API keeps it.
  onlineSince: integer('online_since', { mode: 'timestamp_ms' }),
  onlineSinceApprox: integer('online_since_approx', { mode: 'boolean' }).notNull().default(false),
  // The last game version read from the appmanifest: it is shown even when the file is not there.
  gameBuildId: text('game_build_id'),
  gameBranch: text('game_branch'),
  gameUpdatedAt: integer('game_updated_at', { mode: 'timestamp_ms' }),
});

export const OPERATION_STATUSES = ['running', 'succeeded', 'failed'] as const;
export type OperationStatus = (typeof OPERATION_STATUSES)[number];

// What the executor does to the server, one row each. At most one row is `running`: the executor
// has a single slot, and the reconciliation checks it when the API starts.
export const operations = sqliteTable(
  'operations',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    kind: text({ enum: OPERATION_KINDS }).notNull(),
    // NULL is the System. No foreign key, like the activity: a user is never deleted.
    requestedBy: integer('requested_by'),
    // Kept so an operation resumed after a restart of the API can still say who asked.
    requestedByName: text('requested_by_name'),
    status: text({ enum: OPERATION_STATUSES }).notNull(),
    step: text().notNull(),
    errorCode: text('error_code'),
    // The token of the backup lock this operation holds, so a restart can take it over.
    lockToken: text('lock_token'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
    // When the controller was told to start the game, and whether the log showed a download since:
    // the time limit of "Falhou ao ligar" is worked out from both, also after a restart of the API.
    startAttemptAt: integer('start_attempt_at', { mode: 'timestamp_ms' }),
    sawDownload: integer('saw_download', { mode: 'boolean' }).notNull().default(false),
    // The failure of the attempt and the sanitized last lines, as JSON `{ lines, truncated }`.
    failureReason: text('failure_reason', { enum: START_FAILURE_REASONS }),
    failureAt: integer('failure_at', { mode: 'timestamp_ms' }),
    failureLines: text('failure_lines'),
  },
  (table) => [
    index('operations_running_idx').on(table.status).where(sql.raw(`status = 'running'`)),
  ],
);
