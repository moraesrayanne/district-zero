import { type Author, type OperationKind, type StartFailureReason } from '@dz/shared';
import { and, desc, eq, inArray, isNotNull, max } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { operations, type OperationStatus } from './schema';

export interface OperationRecord {
  id: number;
  kind: OperationKind;
  requestedBy: Author;
  status: OperationStatus;
  step: string;
  errorCode: string | null;
  lockToken: string | null;
  createdAt: Date;
}

export interface NewOperation {
  kind: OperationKind;
  requestedBy: Author;
  step: string;
  lockToken: string;
  now: Date;
}

export interface StartAttempt {
  startedAt: Date;
  sawDownload: boolean;
}

// What the supervisor keeps of an attempt that failed. The lines are already sanitized.
export interface SavedStartFailure {
  operationId: number;
  reason: StartFailureReason;
  attemptStartedAt: Date;
  sawDownload: boolean;
  failedAt: Date;
  lines: string[];
  truncated: boolean;
}

const STARTING_KINDS = ['start', 'restart', 'recover'] as const;

export interface OperationsRepository {
  create(input: NewOperation): Promise<number>;
  setStep(id: number, step: string, now: Date): Promise<void>;
  finish(
    id: number,
    result: { status: 'succeeded' | 'failed'; errorCode: string | null },
    now: Date,
  ): Promise<void>;
  running(): Promise<OperationRecord[]>;
  markAttempt(id: number, at: Date): Promise<void>;
  markDownload(id: number, now: Date): Promise<void>;
  attemptOf(id: number): Promise<StartAttempt | null>;
  saveFailure(failure: Omit<SavedStartFailure, 'attemptStartedAt' | 'sawDownload'>): Promise<void>;
  // The failure of the last attempt that has one.
  latestFailure(): Promise<SavedStartFailure | null>;
  // When the last start that reached On finished (a start, a restart or a recover): the cycle
  // of the changes begins there.
  lastReachedOn(): Promise<Date | null>;
}

interface StoredLines {
  lines: string[];
  truncated: boolean;
}

function readStoredLines(text: string | null): StoredLines {
  if (text === null) return { lines: [], truncated: false };
  try {
    const parsed = JSON.parse(text) as Partial<StoredLines>;
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.filter((line): line is string => typeof line === 'string')
      : [];
    return { lines, truncated: parsed.truncated === true };
  } catch {
    return { lines: [], truncated: false };
  }
}

function toAuthor(userId: number | null, name: string | null): Author {
  if (userId === null) return { kind: 'system' };
  return { kind: 'user', id: userId, name: name ?? `user ${userId}` };
}

export function createOperationsRepository(db: Db): OperationsRepository {
  return {
    async create({ kind, requestedBy, step, lockToken, now }) {
      const [row] = await db
        .insert(operations)
        .values({
          kind,
          requestedBy: requestedBy.kind === 'user' ? requestedBy.id : null,
          requestedByName: requestedBy.kind === 'user' ? requestedBy.name : null,
          status: 'running',
          step,
          lockToken,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: operations.id });
      if (!row) throw new Error('the operation was not saved');
      return row.id;
    },

    async setStep(id, step, now) {
      await db.update(operations).set({ step, updatedAt: now }).where(eq(operations.id, id));
    },

    async finish(id, { status, errorCode }, now) {
      await db
        .update(operations)
        .set({ status, errorCode, updatedAt: now, finishedAt: now })
        .where(eq(operations.id, id));
    },

    async lastReachedOn() {
      const [row] = await db
        .select({ at: max(operations.finishedAt) })
        .from(operations)
        .where(and(eq(operations.status, 'succeeded'), inArray(operations.kind, STARTING_KINDS)));
      return row?.at ?? null;
    },

    async running() {
      const rows = await db.select().from(operations).where(eq(operations.status, 'running'));
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        requestedBy: toAuthor(row.requestedBy, row.requestedByName),
        status: row.status,
        step: row.step,
        errorCode: row.errorCode,
        lockToken: row.lockToken,
        createdAt: row.createdAt,
      }));
    },

    async markAttempt(id, at) {
      await db
        .update(operations)
        .set({ startAttemptAt: at, sawDownload: false, updatedAt: at })
        .where(eq(operations.id, id));
    },

    async markDownload(id, now) {
      await db
        .update(operations)
        .set({ sawDownload: true, updatedAt: now })
        .where(eq(operations.id, id));
    },

    async attemptOf(id) {
      const [row] = await db.select().from(operations).where(eq(operations.id, id));
      if (!row || row.startAttemptAt === null) return null;
      return { startedAt: row.startAttemptAt, sawDownload: row.sawDownload };
    },

    async saveFailure({ operationId, reason, failedAt, lines, truncated }) {
      await db
        .update(operations)
        .set({
          failureReason: reason,
          failureAt: failedAt,
          failureLines: JSON.stringify({ lines, truncated }),
        })
        .where(eq(operations.id, operationId));
    },

    async latestFailure() {
      const [row] = await db
        .select()
        .from(operations)
        .where(and(isNotNull(operations.failureReason), isNotNull(operations.startAttemptAt)))
        .orderBy(desc(operations.id))
        .limit(1);
      if (!row?.failureReason || !row.failureAt || !row.startAttemptAt) return null;
      const stored = readStoredLines(row.failureLines);
      return {
        operationId: row.id,
        reason: row.failureReason,
        attemptStartedAt: row.startAttemptAt,
        sawDownload: row.sawDownload,
        failedAt: row.failureAt,
        lines: stored.lines,
        truncated: stored.truncated,
      };
    },
  };
}
