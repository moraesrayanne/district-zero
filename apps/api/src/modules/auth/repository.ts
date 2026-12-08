import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { UsernameTakenError } from './errors';
import { users } from './schema';

export type User = typeof users.$inferSelect;

export interface NewUser {
  username: string;
  passwordHash: string;
  mustChangePassword: boolean;
  temporaryPasswordExpiresAt: Date | null;
  now: Date;
}

export interface UserRepository {
  // The UNIQUE constraint on the username decides a race between two creations.
  create(user: NewUser): Promise<User>;
  findByUsername(username: string): Promise<User | undefined>;
  findById(id: number): Promise<User | undefined>;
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
  };
}
