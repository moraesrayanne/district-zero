import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { playerSessions } from './schema';

export const PURGE_BATCH_SIZE = 500;

export interface PlayerSessionRow {
  id: number;
  name: string;
  joinedAt: Date;
  leftAt: Date | null;
}

export interface PlayerSessionsRepository {
  // False when the same (name, joinedAt) is already there: the write can be repeated.
  open(session: { name: string; joinedAt: Date }): Promise<boolean>;
  // Closes the latest open visit of the name that started at or before `leftAt`. False when there
  // is none (a log cut in the middle, or a leave already applied): no orphan row is created.
  close(session: { name: string; leftAt: Date }): Promise<boolean>;
  // Ends, at `at`, every visit that is still open and started before it: the game stopped or
  // crashed without writing the leave. A visit that started at or after `at` is left alone. Says how many.
  closeOpenBefore(at: Date): Promise<number>;
  // The visits that began at or after `since`, plus the ones still open, newest first, after the
  // position `before` (the last row of the previous page). Only the columns of the table: name and times.
  list(query: {
    since: Date;
    before?: { at: number; id: number } | undefined;
    limit: number;
  }): Promise<PlayerSessionRow[]>;
  // Deletes the visits that started before the cutoff, in small batches. Says how many.
  purgeBefore(cutoff: Date, batchSize?: number): Promise<number>;
}

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

export function createPlayerSessionsRepository(db: Db): PlayerSessionsRepository {
  return {
    async open({ name, joinedAt }) {
      const result = await db
        .insert(playerSessions)
        .values({ name, joinedAt, leftAt: null })
        .onConflictDoNothing();
      return result.changes > 0;
    },

    close({ name, leftAt }) {
      // The driver is synchronous, so is the body of the transaction.
      return new Promise((resolve) => {
        resolve(
          db.transaction((tx) => {
            const open = tx
              .select({ id: playerSessions.id })
              .from(playerSessions)
              .where(
                and(
                  eq(playerSessions.name, name),
                  isNull(playerSessions.leftAt),
                  lte(playerSessions.joinedAt, leftAt),
                ),
              )
              .orderBy(desc(playerSessions.joinedAt))
              .limit(1)
              .get();
            if (!open) return false;
            tx.update(playerSessions).set({ leftAt }).where(eq(playerSessions.id, open.id)).run();
            return true;
          }),
        );
      });
    },

    async closeOpenBefore(at) {
      const result = await db
        .update(playerSessions)
        .set({ leftAt: at })
        .where(and(isNull(playerSessions.leftAt), lt(playerSessions.joinedAt, at)));
      return Number(result.changes);
    },

    async list({ since, before, limit }) {
      const inWindow = or(gte(playerSessions.joinedAt, since), isNull(playerSessions.leftAt));
      const afterCursor = before
        ? or(
            lt(playerSessions.joinedAt, new Date(before.at)),
            and(eq(playerSessions.joinedAt, new Date(before.at)), lt(playerSessions.id, before.id)),
          )
        : undefined;
      return db
        .select({
          id: playerSessions.id,
          name: playerSessions.name,
          joinedAt: playerSessions.joinedAt,
          leftAt: playerSessions.leftAt,
        })
        .from(playerSessions)
        .where(and(inWindow, afterCursor))
        .orderBy(desc(playerSessions.joinedAt), desc(playerSessions.id))
        .limit(limit);
    },

    async purgeBefore(cutoff, batchSize = PURGE_BATCH_SIZE) {
      let deleted = 0;
      for (;;) {
        const rows = await db
          .select({ id: playerSessions.id })
          .from(playerSessions)
          .where(lt(playerSessions.joinedAt, cutoff))
          .orderBy(asc(playerSessions.id))
          .limit(batchSize);
        if (rows.length === 0) return deleted;
        await db.delete(playerSessions).where(
          inArray(
            playerSessions.id,
            rows.map((row) => row.id),
          ),
        );
        deleted += rows.length;
        if (rows.length < batchSize) return deleted;
        // The next batch waits for the other work of the process.
        await yieldToEventLoop();
      }
    },
  };
}
