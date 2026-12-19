import { and, eq, inArray, isNotNull, isNull, lt, ne, or, type SQL } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { sessions, users, type SessionStage } from './schema';

// What the rest of the module needs to judge a session.
export interface SessionRow {
  id: number;
  userId: number;
  username: string;
  role: string;
  stage: SessionStage;
  createdAt: Date;
  lastUsedAt: Date;
  revokedAt: Date | null;
}

export interface SessionListRow extends SessionRow {
  userAgent: string | null;
}

export interface NewSession {
  tokenHash: string;
  userId: number;
  stage: SessionStage;
  ip: string | null;
  userAgent: string | null;
  now: Date;
}

// For each stage, the moment a session stops counting: a row is stale once `lastUsedAt` (active)
// or `createdAt` (the login stages) is older than the cutoff.
export interface StaleCutoffs {
  revokedBefore: Date;
  activeLastUsedBefore: Date;
  totpRequiredCreatedBefore: Date;
  firstAccessCreatedBefore: Date;
}

export interface SessionRepository {
  findByTokenHash(tokenHash: string): Promise<SessionRow | undefined>;
  insert(session: NewSession): Promise<void>;
  touch(id: number, now: Date): Promise<void>;
  // False when the session is already revoked (or does not exist), so a race has one winner.
  revoke(id: number, reason: string, now: Date): Promise<boolean>;
  // Revokes the old session and creates the new one in a single step. False when the old one was
  // revoked in the meantime, and then nothing is created.
  replace(
    oldId: number,
    reason: string,
    next: Pick<NewSession, 'tokenHash' | 'stage' | 'now'>,
  ): Promise<boolean>;
  revokeAllOfUser(
    userId: number,
    except: number | undefined,
    reason: string,
    now: Date,
  ): Promise<number>;
  // The rows with these ids that are not revoked, in one query.
  findOpenByIds(ids: readonly number[]): Promise<SessionRow[]>;
  deleteStale(cutoffs: StaleCutoffs): Promise<number>;
  // Wipes the IP of the sessions created before `cutoff`. Returns how many rows lost an IP.
  clearIpsCreatedBefore(cutoff: Date): Promise<number>;
  // The `active` sessions of a user that are not revoked, with the User-Agent they were made with.
  findActiveOfUser(userId: number): Promise<SessionListRow[]>;
  mustChangePassword(userId: number): Promise<boolean>;
}

const columns = {
  id: sessions.id,
  userId: sessions.userId,
  username: users.username,
  role: users.role,
  stage: sessions.stage,
  createdAt: sessions.createdAt,
  lastUsedAt: sessions.lastUsedAt,
  revokedAt: sessions.revokedAt,
};

export function createSessionRepository(db: Db): SessionRepository {
  const open = () =>
    db.select(columns).from(sessions).innerJoin(users, eq(users.id, sessions.userId));

  const values = (session: NewSession) => ({
    tokenHash: session.tokenHash,
    userId: session.userId,
    stage: session.stage,
    createdAt: session.now,
    lastUsedAt: session.now,
    ip: session.ip,
    userAgent: session.userAgent,
  });

  return {
    async findByTokenHash(tokenHash) {
      const [row] = await open().where(eq(sessions.tokenHash, tokenHash));
      return row;
    },

    async insert(session) {
      await db.insert(sessions).values(values(session));
    },

    async touch(id, now) {
      await db.update(sessions).set({ lastUsedAt: now }).where(eq(sessions.id, id));
    },

    async revoke(id, reason, now) {
      const rows = await db
        .update(sessions)
        .set({ revokedAt: now, revokedReason: reason })
        .where(and(eq(sessions.id, id), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id });
      return rows.length > 0;
    },

    // The driver is synchronous, so the transaction body is too: BEGIN and COMMIT with no other
    // statement of this process in between.
    replace(oldId, reason, next) {
      return Promise.resolve(
        db.transaction((tx) => {
          const [previous] = tx
            .update(sessions)
            .set({ revokedAt: next.now, revokedReason: reason })
            .where(and(eq(sessions.id, oldId), isNull(sessions.revokedAt)))
            .returning({
              userId: sessions.userId,
              ip: sessions.ip,
              userAgent: sessions.userAgent,
            })
            .all();
          if (!previous) return false;

          // The new token belongs to the same person on the same browser.
          tx.insert(sessions)
            .values(values({ ...next, ...previous }))
            .run();
          return true;
        }),
      );
    },

    async revokeAllOfUser(userId, except, reason, now) {
      const rows = await db
        .update(sessions)
        .set({ revokedAt: now, revokedReason: reason })
        .where(
          and(
            eq(sessions.userId, userId),
            isNull(sessions.revokedAt),
            except === undefined ? undefined : ne(sessions.id, except),
          ),
        )
        .returning({ id: sessions.id });
      return rows.length;
    },

    async findActiveOfUser(userId) {
      return db
        .select({ ...columns, userAgent: sessions.userAgent })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(
          and(
            eq(sessions.userId, userId),
            eq(sessions.stage, 'active'),
            isNull(sessions.revokedAt),
          ),
        );
    },

    async findOpenByIds(ids) {
      if (ids.length === 0) return [];
      return open().where(and(inArray(sessions.id, [...ids]), isNull(sessions.revokedAt)));
    },

    async deleteStale(cutoffs) {
      const stale: SQL | undefined = or(
        and(isNotNull(sessions.revokedAt), lt(sessions.revokedAt, cutoffs.revokedBefore)),
        and(eq(sessions.stage, 'active'), lt(sessions.lastUsedAt, cutoffs.activeLastUsedBefore)),
        and(
          eq(sessions.stage, 'totp_required'),
          lt(sessions.createdAt, cutoffs.totpRequiredCreatedBefore),
        ),
        and(
          eq(sessions.stage, 'first_access'),
          lt(sessions.createdAt, cutoffs.firstAccessCreatedBefore),
        ),
      );
      const rows = await db.delete(sessions).where(stale).returning({ id: sessions.id });
      return rows.length;
    },

    async clearIpsCreatedBefore(cutoff) {
      const rows = await db
        .update(sessions)
        .set({ ip: null })
        .where(and(isNotNull(sessions.ip), lt(sessions.createdAt, cutoff)))
        .returning({ id: sessions.id });
      return rows.length;
    },

    async mustChangePassword(userId) {
      const [row] = await db
        .select({ mustChangePassword: users.mustChangePassword })
        .from(users)
        .where(eq(users.id, userId));
      return row?.mustChangePassword ?? false;
    },
  };
}
