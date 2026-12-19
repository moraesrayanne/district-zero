import { randomBytes } from 'node:crypto';
import { Username, type Role, type TotpEnrollment } from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { type ActivityService } from '../activity';
import {
  InvalidUsernameError,
  LastAdminError,
  UserNotFoundError,
  UsernameTakenError,
} from './errors';
import { type PasswordHasher, type SecretCipher } from './ports';
import { readRole } from './role';
import { type User, type UserRepository } from './repository';
import { generateTemporaryPassword } from './temporary-password';
import { TOTP_SECRET_BYTES, base32Decode, base32Encode, buildOtpauthUri, verifyTotp } from './totp';

// With it a person does the first access and registers their own phone as the 2FA. After that,
// the reset (E3-05) is the way to get a new one.
export const TEMPORARY_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;

// How long a new secret may wait for its first valid code before it is thrown away.
export const PENDING_TOTP_TTL_MS = 30 * 60 * 1000;

export interface CreatedUser {
  id: number;
  username: string;
  role: Role;
  // The only copy: the database keeps just the hash. Whoever receives it shows it once and drops it.
  temporaryPassword: string;
  temporaryPasswordExpiresAt: Date;
}

// Why the sessions of a reset ended; the column is free text, so the CLI and the tests agree here.
export const CLI_RESET_REASON = 'cli_reset';

export interface ResetUserResult {
  id: number;
  username: string;
  // The only copy, as in CreatedUser.
  temporaryPassword: string;
  temporaryPasswordExpiresAt: Date;
  sessionsEnded: number;
}

export interface RoleChangeResult {
  id: number;
  username: string;
  // What the account had before; `changed` is false when it already had the asked profile.
  previous: Role;
  role: Role;
  changed: boolean;
}

export interface AuthService {
  // There is no sign-up: accounts exist because someone with access to the VPS ran the CLI. The
  // profile is `admin` unless the caller asks for another (ADR-0018).
  createUser(username: string, role?: Role): Promise<CreatedUser>;
  // Changes the profile of an account (the only way to do it, ADR-0018). Refuses with
  // LastAdminError to demote the only Administrator; nothing is recorded when nothing changed. The
  // sessions need no revocation: they read the profile of the account at every request.
  setUserRole(userId: number, role: Role): Promise<RoleChangeResult>;
  // The account a typed name points to (read as the login reads it); undefined when there is none
  // or the name could not belong to one.
  findUser(username: string): Promise<{ id: number; username: string } | undefined>;
  // The names of the accounts that exist among `ids`; an id with no account is not in the map.
  usernamesOf(ids: readonly number[]): Promise<Map<number, string>>;
  // The recovery path (AUT-04, AUT-05): the account goes back to the state of a new one, with a
  // new temporary password, no 2FA, no lock and no sessions, so the next login is a first access.
  // Safe to repeat: the newest temporary password replaces the one before.
  resetUser(userId: number): Promise<ResetUserResult>;
  // What the person needs to add the account to an authenticator. A pending secret that has not
  // expired is returned again (the page was reloaded); otherwise a new one is made and stored
  // encrypted as the pending one.
  // `replacePending` throws away a pending secret that is still valid and makes a new one: the
  // person who reconfigures the 2FA starts over, and the old secret keeps working until the
  // confirmation.
  startTotpEnrollment(
    userId: number,
    options?: { replacePending?: boolean },
  ): Promise<TotpEnrollment>;
  // Checks a code against the pending secret and, if it is right, makes that secret the confirmed
  // one in a single step (the code is spent, the pending secret is cleared, the failures are
  // zeroed). It does not touch sessions or the activity: the caller decides what the new 2FA means.
  confirmTotpEnrollment(userId: number, code: string): Promise<TotpConfirmation>;
  // Checks a code against the confirmed secret (login) or the pending one (first access, 2FA
  // reconfiguration). A valid code is spent: it is refused if it comes again.
  verifyTotpCode(userId: number, code: string, target: TotpTarget): Promise<TotpVerification>;
}

export type TotpTarget = 'confirmed' | 'pending';

// 'no_secret' means there is no pending secret, or it expired: the person asks for a new one.
export type TotpConfirmation = 'confirmed' | 'invalid' | 'no_secret';

// 'no_secret' sends the person to the first access; 'invalid' covers a wrong code, a reused one
// and one outside the window (the caller counts all of them as a failed attempt).
export type TotpVerification = 'valid' | 'invalid' | 'no_secret';

export interface AuthServiceDeps {
  repository: UserRepository;
  hasher: PasswordHasher;
  cipher: SecretCipher;
  clock: Clock;
  activity: Pick<ActivityService, 'record'>;
  generatePassword?: () => string;
  generateTotpSecret?: () => Buffer;
}

function hasLivePendingSecret(
  user: User,
  now: Date,
): user is User & { totpPendingSecret: string; totpPendingExpiresAt: Date } {
  return (
    user.totpPendingSecret !== null &&
    user.totpPendingExpiresAt !== null &&
    user.totpPendingExpiresAt.getTime() > now.getTime()
  );
}

export function createAuthService({
  repository,
  hasher,
  cipher,
  clock,
  activity,
  generatePassword = generateTemporaryPassword,
  generateTotpSecret = () => randomBytes(TOTP_SECRET_BYTES),
}: AuthServiceDeps): AuthService {
  return {
    async createUser(input, role = 'admin') {
      const parsed = Username.safeParse(input);
      if (!parsed.success) throw new InvalidUsernameError();
      const username = parsed.data;

      // Before the hash, which is the expensive part; the constraint still settles a race.
      if (await repository.findByUsername(username)) throw new UsernameTakenError(username);

      const temporaryPassword = generatePassword();
      const passwordHash = await hasher.hash(temporaryPassword);
      const now = clock.now();
      const temporaryPasswordExpiresAt = new Date(now.getTime() + TEMPORARY_PASSWORD_TTL_MS);
      const user = await repository.create({
        username,
        passwordHash,
        mustChangePassword: true,
        temporaryPasswordExpiresAt,
        role,
        now,
      });

      // Never the password, nor the name: the activity is read by every user of the dashboard.
      await activity.record({
        actor: 'system',
        action: 'user.created',
        details: { source: 'cli', userId: user.id, role },
      });

      return { id: user.id, username, role, temporaryPassword, temporaryPasswordExpiresAt };
    },

    async findUser(input) {
      const parsed = Username.safeParse(input);
      if (!parsed.success) return undefined;
      const user = await repository.findByUsername(parsed.data);
      return user && { id: user.id, username: user.username };
    },

    usernamesOf: (ids) => repository.findUsernames([...new Set(ids)]),

    async setUserRole(userId, role) {
      const user = await repository.findById(userId);
      if (!user) throw new UserNotFoundError(userId);

      const change = await repository.changeRole(user.id, role, clock.now());
      if (!change) throw new UserNotFoundError(userId);
      if (change.result === 'last_admin') throw new LastAdminError(user.id);

      const previous = readRole(user.id, change.previous);
      const changed = change.result === 'changed';
      if (changed) {
        // The name stays out, as in user.created.
        await activity.record({
          actor: 'system',
          action: 'user.role_changed',
          details: { source: 'cli', userId: user.id, from: previous, to: role },
        });
      }

      return { id: user.id, username: user.username, previous, role, changed };
    },

    async resetUser(userId) {
      const user = await repository.findById(userId);
      if (!user) throw new UserNotFoundError(userId);

      const temporaryPassword = generatePassword();
      const passwordHash = await hasher.hash(temporaryPassword);
      const now = clock.now();
      const temporaryPasswordExpiresAt = new Date(now.getTime() + TEMPORARY_PASSWORD_TTL_MS);
      const sessionsEnded = await repository.resetCredentials(user.id, {
        passwordHash,
        temporaryPasswordExpiresAt,
        sessionRevokedReason: CLI_RESET_REASON,
        now,
      });
      if (sessionsEnded === undefined) throw new UserNotFoundError(userId);

      // Never the password, nor the name, as in user.created.
      await activity.record({
        actor: 'system',
        action: 'user.reset',
        details: { source: 'cli', userId: user.id },
      });

      return {
        id: user.id,
        username: user.username,
        temporaryPassword,
        temporaryPasswordExpiresAt,
        sessionsEnded,
      };
    },

    async startTotpEnrollment(userId, { replacePending = false } = {}) {
      const user = await repository.findById(userId);
      if (!user) throw new UserNotFoundError(userId);

      const now = clock.now();
      if (!replacePending && hasLivePendingSecret(user, now)) {
        const secret = cipher.decrypt(user.totpPendingSecret);
        return { otpauthUri: buildOtpauthUri({ username: user.username, secret }), secret };
      }

      const secret = base32Encode(generateTotpSecret());
      const expiresAt = new Date(now.getTime() + PENDING_TOTP_TTL_MS);
      // The Base32 text is what gets encrypted: it is also what the person sees and types.
      await repository.setPendingTotpSecret(user.id, cipher.encrypt(secret), expiresAt, now);

      return { otpauthUri: buildOtpauthUri({ username: user.username, secret }), secret };
    },

    async confirmTotpEnrollment(userId, code) {
      const user = await repository.findById(userId);
      if (!user) throw new UserNotFoundError(userId);

      const now = clock.now();
      if (!hasLivePendingSecret(user, now)) return 'no_secret';

      const step = verifyTotp({
        secret: base32Decode(cipher.decrypt(user.totpPendingSecret)),
        code,
        now,
        lastStep: user.totpLastStep,
      });
      if (step === undefined) return 'invalid';

      // False when the secret was replaced or expired since the read above: same as a wrong code.
      const confirmed = await repository.confirmPendingTotp(user.id, {
        pendingSecret: user.totpPendingSecret,
        step,
        now,
      });
      return confirmed ? 'confirmed' : 'invalid';
    },

    async verifyTotpCode(userId, code, target) {
      const user = await repository.findById(userId);
      if (!user) throw new UserNotFoundError(userId);

      const now = clock.now();
      const stored =
        target === 'pending'
          ? hasLivePendingSecret(user, now) && user.totpPendingSecret
          : user.totpSecret;
      if (!stored) return 'no_secret';

      const step = verifyTotp({
        secret: base32Decode(cipher.decrypt(stored)),
        code,
        now,
        lastStep: user.totpLastStep,
      });
      if (step === undefined) return 'invalid';
      // The check above read the last step before this write; if another request spent a step
      // in between, the conditional write fails and this code is the one refused.
      return (await repository.acceptTotpStep(user.id, step)) ? 'valid' : 'invalid';
    },
  };
}
