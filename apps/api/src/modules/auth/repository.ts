import { eq } from 'drizzle-orm';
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
  };
}
