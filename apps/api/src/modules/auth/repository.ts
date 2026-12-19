import { type Role } from '@dz/shared';
import { and, eq, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { UsernameTakenError } from './errors';
import { sessions, users } from './schema';

export type User = typeof users.$inferSelect;

export interface NewUser {
  username: string;
  passwordHash: string;
  mustChangePassword: boolean;
  temporaryPasswordExpiresAt: Date | null;
  role?: Role;
  now: Date;
}

export interface UserRepository {
  // The UNIQUE constraint on the username decides a race between two creations.
  create(user: NewUser): Promise<User>;
  findByUsername(username: string): Promise<User | undefined>;
  findById(id: number): Promise<User | undefined>;
  // The names of the users that exist among `ids`, in one query.
  findUsernames(ids: readonly number[]): Promise<Map<number, string>>;
  // Stores a secret (already encrypted) that waits for its first valid code. False if no such user.
  setPendingTotpSecret(
    userId: number,
    encryptedSecret: string,
    expiresAt: Date,
    now: Date,
  ): Promise<boolean>;
  // Records the step of an accepted code, only if it is greater than the one on record. One
  // conditional UPDATE is atomic: of two requests with the same code (in this process or in
  // another), exactly one gets true.
  acceptTotpStep(userId: number, step: number): Promise<boolean>;
  // Counts one failed attempt and, on the one that reaches the limit, locks the account and zeroes
  // the counter, all in one step. A lock that is already running is left as it is (nothing is
  // counted). Undefined if no such user.
  registerFailedAttempt(
    userId: number,
    now: Date,
    policy: LockoutPolicy,
  ): Promise<FailedAttemptResult | undefined>;
  // A complete login: the counter goes back to zero and no lock remains.
  clearFailedAttempts(userId: number, now: Date): Promise<void>;
  // Stores a new hash of the same password, only if the stored hash is still `previousHash`, so a
  // password changed in the meantime is never overwritten.
  replacePasswordHash(
    userId: number,
    previousHash: string,
    newHash: string,
    now: Date,
  ): Promise<boolean>;
  // First access, password step: stores the new hash, turns `must_change_password` off, drops the
  // temporary password's expiry and stamps `password_changed_at`, only while the stored hash is
  // still `previousHash` and the account still must change it. False means another request got
  // there first (or the password was changed in the meantime), so a temporary password is spent once.
  completePasswordChange(userId: number, change: PasswordChange): Promise<boolean>;
  // A person who is signed in changes the password: stores the new hash and stamps
  // `password_changed_at`, only while the stored hash is still `previousHash`. False means the
  // password was changed in the meantime and nothing is written.
  changePassword(userId: number, change: PasswordChange): Promise<boolean>;
  // Promotes the pending secret to the confirmed one in a single statement: records the accepted
  // step, clears the pending secret and zeroes the failure counter and the lock. Only if the
  // pending secret is still `pendingSecret`, has not expired and the step is newer than the one
  // on record; false otherwise, and nothing changes.
  confirmPendingTotp(userId: number, confirmation: TotpConfirmation): Promise<boolean>;
  // Takes the account back to the state of a new one, all in one transaction: the given
  // temporary password, no 2FA (confirmed or pending), no failed attempts or lock, and every open
  // session ended. Returns how many sessions it ended; undefined if no such user.
  resetCredentials(userId: number, reset: CredentialsReset): Promise<number | undefined>;
  // Gives the user a profile, all in one transaction so the count of administrators cannot change
  // between the check and the write. `last_admin` means nothing was written: the user is the only
  // Administrator and the new profile would leave none. Undefined if no such user.
  changeRole(userId: number, role: Role, now: Date): Promise<RoleChange | undefined>;
}

export type RoleChange =
  | { result: 'changed' | 'unchanged'; previous: string }
  | { result: 'last_admin'; previous: string };

export interface CredentialsReset {
  passwordHash: string;
  temporaryPasswordExpiresAt: Date;
  sessionRevokedReason: string;
  now: Date;
}

export interface PasswordChange {
  previousHash: string;
  newHash: string;
  now: Date;
}

export interface TotpConfirmation {
  pendingSecret: string;
  step: number;
  now: Date;
}

export interface LockoutPolicy {
  maxFailures: number;
  lockMs: number;
}

export interface FailedAttemptResult {
  // Set while the account is locked, whether this attempt started the lock or an earlier one did.
  lockedUntil: Date | null;
  lockStarted: boolean;
}

// SQLITE_CONSTRAINT_UNIQUE (2067) and SQLITE_CONSTRAINT_PRIMARYKEY (1555) are the extended codes.
// Drizzle wraps the driver error, so the code can sit one level down.
function isUniqueViolation(error: unknown): boolean {
  for (let current = error, depth = 0; current instanceof Error && depth < 3; depth++) {
    if ('errcode' in current && (current.errcode === 2067 || current.errcode === 1555)) return true;
    current = current.cause;
  }
  return false;
}

export function createUserRepository(db: Db): UserRepository {
  return {
    async create({ now, ...user }) {
      try {
        const [row] = await db
          .insert(users)
          .values({ ...user, passwordChangedAt: now, createdAt: now, updatedAt: now })
          .returning();
        if (!row) throw new Error('the user insert returned no row');
        return row;
      } catch (error) {
        if (isUniqueViolation(error)) throw new UsernameTakenError(user.username);
        throw error;
      }
    },

    async findByUsername(username) {
      const [row] = await db.select().from(users).where(eq(users.username, username));
      return row;
    },

    async findById(id) {
      const [row] = await db.select().from(users).where(eq(users.id, id));
      return row;
    },

    async findUsernames(ids) {
      if (ids.length === 0) return new Map();
      const rows = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(inArray(users.id, [...ids]));
      return new Map(rows.map((row) => [row.id, row.username]));
    },

    async setPendingTotpSecret(userId, encryptedSecret, expiresAt, now) {
      const rows = await db
        .update(users)
        .set({
          totpPendingSecret: encryptedSecret,
          totpPendingExpiresAt: expiresAt,
          updatedAt: now,
        })
        .where(eq(users.id, userId))
        .returning({ id: users.id });
      return rows.length > 0;
    },

    async acceptTotpStep(userId, step) {
      const rows = await db
        .update(users)
        .set({ totpLastStep: step })
        .where(
          and(eq(users.id, userId), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))),
        )
        .returning({ id: users.id });
      return rows.length > 0;
    },

    registerFailedAttempt(userId, now, { maxFailures, lockMs }) {
      const reached = sql`${users.failedAttempts} + 1 >= ${maxFailures}`;
      const lockUntil = now.getTime() + lockMs;

      // The driver is synchronous, so the body is too: nothing of this process runs in between.
      return Promise.resolve(
        db.transaction((tx): FailedAttemptResult | undefined => {
          const [counted] = tx
            .update(users)
            .set({
              failedAttempts: sql`CASE WHEN ${reached} THEN 0 ELSE ${users.failedAttempts} + 1 END`,
              lockedUntil: sql`CASE WHEN ${reached} THEN ${lockUntil} ELSE ${users.lockedUntil} END`,
              updatedAt: now,
            })
            .where(
              and(eq(users.id, userId), or(isNull(users.lockedUntil), lte(users.lockedUntil, now))),
            )
            .returning({ failedAttempts: users.failedAttempts, lockedUntil: users.lockedUntil })
            .all();
          if (counted) {
            const lockStarted = counted.failedAttempts === 0;
            return { lockedUntil: lockStarted ? counted.lockedUntil : null, lockStarted };
          }

          // Not counted: either the user does not exist or another request locked it first.
          const [current] = tx
            .select({ lockedUntil: users.lockedUntil })
            .from(users)
            .where(eq(users.id, userId))
            .all();
          return current && { lockedUntil: current.lockedUntil, lockStarted: false };
        }),
      );
    },

    async clearFailedAttempts(userId, now) {
      await db
        .update(users)
        .set({ failedAttempts: 0, lockedUntil: null, updatedAt: now })
        .where(eq(users.id, userId));
    },

    async replacePasswordHash(userId, previousHash, newHash, now) {
      const rows = await db
        .update(users)
        .set({ passwordHash: newHash, updatedAt: now })
        .where(and(eq(users.id, userId), eq(users.passwordHash, previousHash)))
        .returning({ id: users.id });
      return rows.length > 0;
    },

    async completePasswordChange(userId, { previousHash, newHash, now }) {
      const rows = await db
        .update(users)
        .set({
          passwordHash: newHash,
          mustChangePassword: false,
          temporaryPasswordExpiresAt: null,
          passwordChangedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(users.id, userId),
            eq(users.passwordHash, previousHash),
            eq(users.mustChangePassword, true),
          ),
        )
        .returning({ id: users.id });
      return rows.length > 0;
    },

    async changePassword(userId, { previousHash, newHash, now }) {
      const rows = await db
        .update(users)
        .set({ passwordHash: newHash, passwordChangedAt: now, updatedAt: now })
        .where(and(eq(users.id, userId), eq(users.passwordHash, previousHash)))
        .returning({ id: users.id });
      return rows.length > 0;
    },

    async confirmPendingTotp(userId, { pendingSecret, step, now }) {
      // One conditional UPDATE: the checks and the writes cannot be split by another request.
      const rows = await db
        .update(users)
        .set({
          totpSecret: pendingSecret,
          totpLastStep: step,
          totpPendingSecret: null,
          totpPendingExpiresAt: null,
          failedAttempts: 0,
          lockedUntil: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(users.id, userId),
            eq(users.totpPendingSecret, pendingSecret),
            gt(users.totpPendingExpiresAt, now),
            or(isNull(users.totpLastStep), lt(users.totpLastStep, step)),
          ),
        )
        .returning({ id: users.id });
      return rows.length > 0;
    },

    changeRole(userId, role, now) {
      return Promise.resolve(
        db.transaction((tx): RoleChange | undefined => {
          const [user] = tx
            .select({ role: users.role })
            .from(users)
            .where(eq(users.id, userId))
            .all();
          if (!user) return undefined;
          if (user.role === role) return { result: 'unchanged', previous: user.role };

          if (user.role === 'admin') {
            const [admins] = tx
              .select({ total: sql<number>`count(*)` })
              .from(users)
              .where(eq(users.role, 'admin'))
              .all();
            if ((admins?.total ?? 0) <= 1) return { result: 'last_admin', previous: user.role };
          }

          tx.update(users).set({ role, updatedAt: now }).where(eq(users.id, userId)).run();
          return { result: 'changed', previous: user.role };
        }),
      );
    },

    // The driver is synchronous, so the body is too: nothing of this process runs in between.
    resetCredentials(userId, reset) {
      return Promise.resolve(
        db.transaction((tx) => {
          const [user] = tx
            .update(users)
            .set({
              passwordHash: reset.passwordHash,
              mustChangePassword: true,
              temporaryPasswordExpiresAt: reset.temporaryPasswordExpiresAt,
              totpSecret: null,
              totpPendingSecret: null,
              totpPendingExpiresAt: null,
              totpLastStep: null,
              failedAttempts: 0,
              lockedUntil: null,
              passwordChangedAt: reset.now,
              updatedAt: reset.now,
            })
            .where(eq(users.id, userId))
            .returning({ id: users.id })
            .all();
          if (!user) return undefined;

          return tx
            .update(sessions)
            .set({ revokedAt: reset.now, revokedReason: reset.sessionRevokedReason })
            .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
            .returning({ id: sessions.id })
            .all().length;
        }),
      );
    },
  };
}
