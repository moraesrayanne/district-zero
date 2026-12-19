import { type FirstAccessStep, type TotpEnrollment } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type ActivityService } from '../activity';
import { createFailureRecorder, isLocked, lockedError } from './lockout';
import { type TotpLoginResult } from './login-service';
import { type PasswordHasher } from './ports';
import { readRole } from './role';
import { type User, type UserRepository } from './repository';
import { type AuthService } from './service';
import { type SessionInfo, type SessionOrigin, type SessionsService } from './sessions';

export interface FirstAccessService {
  // Step `password`. Throws AppError (CONFLICT, PASSWORD_REUSED, TEMPORARY_PASSWORD_EXPIRED,
  // UNAUTHORIZED). The session stays at `first_access`; the next step is `totp`.
  changePassword(session: SessionInfo, newPassword: string): Promise<void>;
  // Step `totp`: the secret to add to the authenticator, the same one while it has not expired.
  // Throws AppError (CONFLICT, UNAUTHORIZED).
  startTotp(session: SessionInfo): Promise<TotpEnrollment>;
  // Step `totp`: the first valid code makes the secret definitive and the session `active`, with a
  // new token. Throws AppError (INVALID_CODE, ACCOUNT_LOCKED, CONFLICT, UNAUTHORIZED).
  confirmTotp(
    session: SessionInfo,
    code: string,
    context: { origin: SessionOrigin },
  ): Promise<TotpLoginResult>;
}

export interface FirstAccessServiceDeps {
  repository: UserRepository;
  auth: Pick<AuthService, 'startTotpEnrollment' | 'confirmTotpEnrollment'>;
  sessions: Pick<SessionsService, 'promote' | 'revoke'>;
  hasher: PasswordHasher;
  clock: Clock;
  activity: Pick<ActivityService, 'record'>;
}

// Read from the user, never from the browser. Undefined when there is nothing left to do.
function stepOf(user: User): FirstAccessStep | undefined {
  if (user.mustChangePassword) return 'password';
  return user.totpSecret === null ? 'totp' : undefined;
}

const wrongStep = (step: FirstAccessStep) =>
  new AppError('CONFLICT', 'That is not the current step of the first access', {
    details: { step },
  });

const signInAgain = () => new AppError('UNAUTHORIZED', 'Sign in to continue');

export function createFirstAccessService({
  repository,
  auth,
  sessions,
  hasher,
  clock,
  activity,
}: FirstAccessServiceDeps): FirstAccessService {
  const fail = createFailureRecorder({ repository, sessions, clock, activity });

  async function requireStep(session: SessionInfo, expected: FirstAccessStep): Promise<User> {
    const user = await repository.findById(session.userId);
    if (!user) {
      await sessions.revoke(session.id, 'user_missing');
      throw signInAgain();
    }

    const step = stepOf(user);
    if (step === undefined) {
      // Nothing left to do: this session is a leftover and the person signs in the normal way.
      await sessions.revoke(session.id, 'first_access_done');
      throw signInAgain();
    }
    if (step !== expected) throw wrongStep(step);
    return user;
  }

  return {
    async changePassword(session, newPassword) {
      const user = await requireStep(session, 'password');

      // The temporary password may run out while the session (30 min) is still open.
      const expiresAt = user.temporaryPasswordExpiresAt;
      if (expiresAt !== null && expiresAt.getTime() <= clock.now().getTime()) {
        await sessions.revoke(session.id, 'temporary_password_expired');
        throw new AppError('TEMPORARY_PASSWORD_EXPIRED', 'The temporary password has expired');
      }

      if (await hasher.verify(user.passwordHash, newPassword)) {
        throw new AppError(
          'PASSWORD_REUSED',
          'The new password must differ from the temporary one',
        );
      }

      const changed = await repository.completePasswordChange(user.id, {
        previousHash: user.passwordHash,
        newHash: await hasher.hash(newPassword),
        now: clock.now(),
      });
      // Another request spent the temporary password first.
      if (!changed) throw wrongStep('totp');
    },

    async startTotp(session) {
      const user = await requireStep(session, 'totp');
      return auth.startTotpEnrollment(user.id);
    },

    async confirmTotp(session, code, { origin }) {
      const user = await requireStep(session, 'totp');

      if (isLocked(user, clock.now())) {
        await sessions.revoke(session.id, 'locked');
        throw lockedError(user.lockedUntil);
      }

      const result = await auth.confirmTotpEnrollment(user.id, code);
      // The secret is gone or expired: the screen asks for a new one.
      if (result === 'no_secret') throw wrongStep('totp');
      if (result === 'invalid') {
        return fail(user, 'code', origin, new AppError('INVALID_CODE', 'Wrong code'), session);
      }

      await activity.record({
        actor: user.id,
        action: 'auth.first_access_completed',
        ip: origin.ip,
      });
      const issued = await sessions.promote(session.id, 'active');
      if (!issued) throw signInAgain();
      return {
        session: issued,
        user: { id: user.id, username: user.username, role: readRole(user.id, user.role) },
      };
    },
  };
}
