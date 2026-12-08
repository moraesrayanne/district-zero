import { randomBytes } from 'node:crypto';
import { Username, type TotpEnrollment } from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { type ActivityService } from '../activity';
import { InvalidUsernameError, UserNotFoundError, UsernameTakenError } from './errors';
import { type PasswordHasher, type SecretCipher } from './ports';
import { type UserRepository } from './repository';
import { generateTemporaryPassword } from './temporary-password';
import { TOTP_SECRET_BYTES, base32Decode, base32Encode, buildOtpauthUri, verifyTotp } from './totp';

// With it a person does the first access and registers their own phone as the 2FA. After that,
// the reset (E3-05) is the way to get a new one.
export const TEMPORARY_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;

// How long a new secret may wait for its first valid code before it is thrown away.
export const PENDING_TOTP_TTL_MS = 15 * 60 * 1000;

export interface CreatedUser {
  id: number;
  username: string;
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

export interface AuthService {
  // There is no sign-up: accounts exist because someone with access to the VPS ran the CLI.
  createUser(username: string): Promise<CreatedUser>;
  // The account a typed name points to (read as the login reads it); undefined when there is none
  // or the name could not belong to one.
  findUser(username: string): Promise<{ id: number; username: string } | undefined>;
  // The recovery path (AUT-04, AUT-05): the account goes back to the state of a new one, with a
  // new temporary password, no 2FA, no lock and no sessions, so the next login is a first access.
  // Safe to repeat: the newest temporary password replaces the one before.
  resetUser(userId: number): Promise<ResetUserResult>;
  // Makes a new secret for the account, stores it encrypted as the pending one (replacing any
  // earlier pending secret) and returns what the person needs to add it to an authenticator.
  startTotpEnrollment(userId: number): Promise<TotpEnrollment>;
  // Checks a code against the confirmed secret (login) or the pending one (first access, 2FA
  // reconfiguration). A valid code is spent: it is refused if it comes again.
  verifyTotpCode(userId: number, code: string, target: TotpTarget): Promise<TotpVerification>;
}

export type TotpTarget = 'confirmed' | 'pending';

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
    async createUser(input) {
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
        now,
      });

      // Never the password, nor the name: the activity is read by every user of the dashboard.
      await activity.record({
        actor: 'system',
        action: 'user.created',
        details: { source: 'cli', userId: user.id },
      });

      return { id: user.id, username, temporaryPassword, temporaryPasswordExpiresAt };
    },

    async findUser(input) {
      const parsed = Username.safeParse(input);
      if (!parsed.success) return undefined;
      const user = await repository.findByUsername(parsed.data);
      return user && { id: user.id, username: user.username };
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

    async startTotpEnrollment(userId) {
      const user = await repository.findById(userId);
      if (!user) throw new UserNotFoundError(userId);

      const secret = base32Encode(generateTotpSecret());
      const now = clock.now();
      const expiresAt = new Date(now.getTime() + PENDING_TOTP_TTL_MS);
      // The Base32 text is what gets encrypted: it is also what the person sees and types.
      await repository.setPendingTotpSecret(user.id, cipher.encrypt(secret), expiresAt, now);

      return { otpauthUri: buildOtpauthUri({ username: user.username, secret }), secret };
    },

    async verifyTotpCode(userId, code, target) {
      const user = await repository.findById(userId);
      if (!user) throw new UserNotFoundError(userId);

      const now = clock.now();
      const pendingIsLive =
        user.totpPendingExpiresAt !== null && user.totpPendingExpiresAt.getTime() > now.getTime();
      const stored =
        target === 'pending' ? pendingIsLive && user.totpPendingSecret : user.totpSecret;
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
