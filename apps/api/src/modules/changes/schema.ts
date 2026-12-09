import {
  CHANGE_INTENT_TYPES,
  CHANGE_SET_KINDS,
  CHANGE_SET_STATUSES,
  CHANGE_STATUSES,
  type AppliedKey,
  type ChangeIntent,
} from '@dz/shared';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// A group of changes applied in one cycle of the server (ADR-0004). The open one (`pending` or
// `applying`) gathers what people ask for; applying closes it.
export const changeSets = sqliteTable(
  'change_sets',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    status: text({ enum: CHANGE_SET_STATUSES }).notNull(),
    kind: text({ enum: CHANGE_SET_KINDS }).notNull().default('normal'),
    // The ids of the sets that an `undo` takes back; only in an undo.
    undoOf: text('undo_of', { mode: 'json' }).$type<number[]>(),
    // The operation of the executor that applied it.
    operationId: integer('operation_id'),
    // The keys the set changed in the game files, with the value before and the one written.
    appliedKeys: text('applied_keys', { mode: 'json' }).$type<AppliedKey[]>(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    appliedAt: integer('applied_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    // One open set at most, whatever its state: the expression is the same for every row, so
    // a second `pending` or `applying` one (even if the first is `applying`) is refused.
    uniqueIndex('change_sets_open_idx')
      .on(sql`(1)`)
      .where(sql`${table.status} IN ('pending', 'applying')`),
  ],
);

export const changes = sqliteTable(
  'changes',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    // A change never moves to another set.
    changeSetId: integer('change_set_id')
      .notNull()
      .references(() => changeSets.id),
    intent: text({ enum: CHANGE_INTENT_TYPES }).notNull(),
    // The intent as JSON, parsed again with the Zod schema when it is read.
    data: text({ mode: 'json' }).$type<ChangeIntent>().notNull(),
    // `mod:<workshopId>`: what two people can fight over.
    target: text().notNull(),
    // No foreign key, like the activity: a user is never deleted.
    authorUserId: integer('author_user_id').notNull(),
    status: text({ enum: CHANGE_STATUSES }).notNull().default('pending'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
    // Who applied or discarded it; NULL is the System.
    resolvedByUserId: integer('resolved_by_user_id'),
    // The change that took the place of this one (#87).
    replacedBy: integer('replaced_by'),
  },
  (table) => [
    index('changes_set_status_idx').on(table.changeSetId, table.status),
    index('changes_target_idx').on(table.target),
  ],
);

export type ChangeSetRow = typeof changeSets.$inferSelect;
export type ChangeRow = typeof changes.$inferSelect;
