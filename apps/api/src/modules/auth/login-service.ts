import { randomBytes } from 'node:crypto';
import { type LoginBody, type SessionUser } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { type ActivityService } from '../activity';
import { type PasswordHasher } from './ports';
import { type User, type UserRepository } from './repository';
import { type AuthService } from './service';
import {
  type IssuedSession,
  type SessionInfo,
  type SessionOrigin,
  type SessionsService,
} from './sessions';

// Failures of the password and of the code count together, and only a complete login zeroes them.
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

export interface LoginResult {
  next: 'totp' | 'first_access';
  session: IssuedSession;
}

export interface TotpLoginResult {
  session: IssuedSession;
  user: SessionUser;
}

export interface LoginService {
  // The password step. `replaces` is the session the browser already had, if any: it ends once
  // the new one exists. Throws AppError (INVALID_CREDENTIALS, ACCOUNT_LOCKED,
  // TEMPORARY_PASSWORD_EXPIRED).
  login(
    input: LoginBody,
    context: { origin: SessionOrigin; replaces?: number },
  ): Promise<LoginResult>;
  // The code step, for a `totp_required` session. The session it receives is spent either way:
  // promoted on success, ended when the account gets locked. Throws AppError (INVALID_CODE,
  // ACCOUNT_LOCKED, UNAUTHORIZED).
  completeLogin(
    session: SessionInfo,
    code: string,
    context: { origin: SessionOrigin },
  ): Promise<TotpLoginResult>;
}

export interface LoginServiceDeps {
  repository: UserRepository;
  auth: Pick<AuthService, 'verifyTotpCode'>;
  sessions: Pick<SessionsService, 'create' | 'promote' | 'revoke'>;
  hasher: PasswordHasher;
  clock: Clock;
  activity: Pick<ActivityService, 'record'>;
  logger: Pick<Logger, 'info'>;
}

type FailureReason = 'password' | 'code';

const isLocked = (user: Pick<User, 'lockedUntil'>, now: Date): user is { lockedUntil: Date } =>
  user.lockedUntil !== null && user.lockedUntil.getTime() > now.getTime();

const lockedError = (until: Date) =>
  new AppError('ACCOUNT_LOCKED', 'The account is locked for a while', {
    details: { lockedUntil: until.toISOString() },
  });

// The same answer for an unknown user and a wrong password.
const invalidCredentials = () => new AppError('INVALID_CREDENTIALS', 'Wrong username or password');

export function createLoginService({
  repository,
  auth,
  sessions,
  hasher,
  clock,
  activity,
  logger,
}: LoginServiceDeps): LoginService {
  // Made with the current parameters of the hasher, so verifying against it costs what verifying
  // a real hash costs and an unknown name cannot be told apart by the time of the answer.
  let decoyHash: Promise<string> | undefined;
  const decoy = () => (decoyHash ??= hasher.hash(randomBytes(16).toString('hex')));

  // Counts the failure, records it and refuses. The attempt that starts the lock is answered as
  // locked, so the person sees the lock at once instead of one more "wrong".
  async function fail(
    user: User,
    reason: FailureReason,
    origin: SessionOrigin,
    wrong: AppError,
    session?: SessionInfo,
  ): Promise<never> {
    const now = clock.now();
    const result = await repository.registerFailedAttempt(user.id, now, {
      maxFailures: MAX_FAILED_ATTEMPTS,
      lockMs: LOCKOUT_MS,
    });

    // Already locked by a request that came in parallel: it recorded the lock, this one only counts.
    if (result?.lockedUntil && !result.lockStarted) {
      if (session) await sessions.revoke(session.id, 'locked');
      throw lockedError(result.lockedUntil);
    }

    await activity.record({
      actor: user.id,
      action: 'auth.login_failed',
      details: { reason },
      ip: origin.ip,
    });
    if (!result?.lockedUntil) throw wrong;

    await activity.record({
      actor: user.id,
      action: 'auth.locked',
      details: { until: result.lockedUntil.toISOString() },
      ip: origin.ip,
    });
    if (session) await sessions.revoke(session.id, 'locked');
    throw lockedError(result.lockedUntil);
  }

  return {
    async login({ username, password }, { origin, replaces }) {
      const user = await repository.findByUsername(username);
      if (!user) {
        await hasher.verify(await decoy(), password);
        // No name, no record in the activity: a typed name may be a password in the wrong field.
        logger.info('login attempt for an unknown user');
        throw invalidCredentials();
      }

      if (isLocked(user, clock.now())) throw lockedError(user.lockedUntil);

      if (!(await hasher.verify(user.passwordHash, password))) {
        return fail(user, 'password', origin, invalidCredentials());
      }

      if (
        user.temporaryPasswordExpiresAt !== null &&
        user.temporaryPasswordExpiresAt.getTime() <= clock.now().getTime()
      ) {
        throw new AppError('TEMPORARY_PASSWORD_EXPIRED', 'The temporary password has expired');
      }

      // The only moment the password is at hand to be hashed again with the current parameters.
      if (hasher.needsRehash(user.passwordHash)) {
        const rehashed = await hasher.hash(password);
        await repository.replacePasswordHash(user.id, user.passwordHash, rehashed, clock.now());
      }

      const next = user.mustChangePassword || user.totpSecret === null ? 'first_access' : 'totp';
      const session = await sessions.create(
        user.id,
        next === 'first_access' ? 'first_access' : 'totp_required',
        origin,
      );
      if (replaces !== undefined) await sessions.revoke(replaces, 'replaced');
      return { next, session };
    },

    async completeLogin(session, code, { origin }) {
      const user = await repository.findById(session.userId);
      if (!user) {
        await sessions.revoke(session.id, 'user_missing');
        throw new AppError('UNAUTHORIZED', 'Sign in to continue');
      }

      if (isLocked(user, clock.now())) {
        await sessions.revoke(session.id, 'locked');
        throw lockedError(user.lockedUntil);
      }

      const verification = await auth.verifyTotpCode(user.id, code, 'confirmed');
      if (verification === 'no_secret') {
        await sessions.revoke(session.id, 'no_totp');
        throw new AppError('UNAUTHORIZED', 'Sign in to continue');
      }
      if (verification === 'invalid') {
        return fail(user, 'code', origin, new AppError('INVALID_CODE', 'Wrong code'), session);
      }

      const issued = await sessions.promote(session.id, 'active');
      if (!issued) throw new AppError('UNAUTHORIZED', 'Sign in to continue');

      await repository.clearFailedAttempts(user.id, clock.now());
      await activity.record({ actor: user.id, action: 'auth.login', ip: origin.ip });
      return { session: issued, user: { id: user.id, username: user.username } };
    },
  };
}
