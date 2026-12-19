import { sql } from 'drizzle-orm';
import { ROLES } from '@dz/shared';
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Where a session stands in the login: after the password it waits for the TOTP code
// (`totp_required`) or for the first access (`first_access`); only `active` opens the API.
export const SESSION_STAGES = ['totp_required', 'first_access', 'active'] as const;
export type SessionStage = (typeof SESSION_STAGES)[number];

// Both tables are born complete (columns that only later tasks fill included), so the migration
// of the authentication epic is a single one.
export const users = sqliteTable(
  'users',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    // Lowercase, enforced here too: "Ana" and "ana" are one account.
    username: text().notNull().unique(),
    // PHC string ($argon2id$v=19$m=…): the parameters and the salt travel with the hash.
    passwordHash: text('password_hash').notNull(),
    // On at the creation and at every reset: the account does nothing but the first access.
    mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull(),
    // The profile (ADR-0018). Born `admin` so an account made before the profiles stays whole; the
    // check keeps a value no code knows out of the table.
    role: text({ enum: ROLES }).notNull().default('admin'),
    // Set only while the password is a temporary one.
    temporaryPasswordExpiresAt: integer('temporary_password_expires_at', { mode: 'timestamp_ms' }),
    // Confirmed secret, stored encrypted. NULL means the account has no 2FA yet.
    totpSecret: text('totp_secret'),
    // A new secret that was shown but not confirmed yet; it replaces totp_secret on confirmation.
    totpPendingSecret: text('totp_pending_secret'),
    totpPendingExpiresAt: integer('totp_pending_expires_at', { mode: 'timestamp_ms' }),
    // Last accepted TOTP time step, to refuse the same code twice.
    totpLastStep: integer('totp_last_step'),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
    passwordChangedAt: integer('password_changed_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    check('users_username_lowercase', sql`${table.username} = lower(${table.username})`),
    check('users_role_known', sql`${table.role} in ('admin', 'operator')`),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    // Hash of the opaque token in the cookie; the token itself is never stored.
    tokenHash: text('token_hash').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    stage: text({ enum: SESSION_STAGES }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }).notNull(),
    ip: text(),
    // At most 256 characters: the rule is applied where the value is written.
    userAgent: text('user_agent'),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    revokedReason: text('revoked_reason'),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
);
