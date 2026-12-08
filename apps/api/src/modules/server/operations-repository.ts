import { type Author, type OperationKind } from '@dz/shared';
import { eq } from 'drizzle-orm';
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

export interface OperationsRepository {
  create(input: NewOperation): Promise<number>;
  setStep(id: number, step: string, now: Date): Promise<void>;
  finish(
    id: number,
    result: { status: 'succeeded' | 'failed'; errorCode: string | null },
    now: Date,
  ): Promise<void>;
  running(): Promise<OperationRecord[]>;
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
  };
}
