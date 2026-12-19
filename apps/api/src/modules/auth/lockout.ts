import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type ActivityService } from '../activity';
import { type User, type UserRepository } from './repository';
import { type SessionInfo, type SessionOrigin, type SessionsService } from './sessions';

// Failures of the password and of the code count together, and only a complete login zeroes them.
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

// `confirmation` is a wrong password on a sensitive action of a logged-in person (AUT-07): it
// counts with the others, so a stolen session cannot be used to guess the password.
export type FailureReason = 'password' | 'code' | 'confirmation';

export const isLocked = (
  user: Pick<User, 'lockedUntil'>,
  now: Date,
): user is { lockedUntil: Date } =>
  user.lockedUntil !== null && user.lockedUntil.getTime() > now.getTime();

export const lockedError = (until: Date) =>
  new AppError('ACCOUNT_LOCKED', 'The account is locked for a while', {
    details: { lockedUntil: until.toISOString() },
  });

export interface FailureRecorderDeps {
  repository: Pick<UserRepository, 'registerFailedAttempt'>;
  sessions: Pick<SessionsService, 'revoke'>;
  clock: Clock;
  activity: Pick<ActivityService, 'record'>;
}

// Counts the failure, records it and refuses. The attempt that starts the lock is answered as
// locked, so the person sees the lock at once instead of one more "wrong".
export function createFailureRecorder({
  repository,
  sessions,
  clock,
  activity,
}: FailureRecorderDeps) {
  return async function fail(
    user: Pick<User, 'id'>,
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
      ...(reason === 'confirmation'
        ? { action: 'auth.password_confirm_failed' as const }
        : { action: 'auth.login_failed' as const, details: { reason } }),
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
  };
}
