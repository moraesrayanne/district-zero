import { type SessionInfo as SessionListItem, type TotpEnrollment } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type ActivityService } from '../activity';
import { createFailureRecorder, isLocked, lockedError } from './lockout';
import { type PasswordHasher } from './ports';
import { type UserRepository } from './repository';
import { type AuthService } from './service';
import {
  type IssuedSession,
  type SessionInfo,
  type SessionOrigin,
  type SessionsService,
} from './sessions';
import { describeUserAgent } from './user-agent';

// Why the other sessions ended; the column is free text, so the service and the tests agree here.
export const PASSWORD_CHANGED_REASON = 'password_changed';
export const TOTP_CHANGED_REASON = 'totp_changed';
export const REVOKED_BY_USER_REASON = 'revoked_by_user';

// The person is signed in (an `active` session) and, for the first two, has just confirmed the
// password (see requirePasswordConfirmation). Every method throws AppError.
export interface AccountService {
  // CONFLICT when the password was changed in the meantime, PASSWORD_REUSED when the new one is the
  // current one. The other sessions end and the current one gets a new token, returned here.
  changePassword(
    session: SessionInfo,
    newPassword: string,
    context: { origin: SessionOrigin },
  ): Promise<IssuedSession>;
  // A new secret waiting for its first code; the current one keeps working until the confirmation.
  startTotp(session: SessionInfo): Promise<TotpEnrollment>;
  // INVALID_CODE (counts as a failed attempt), ACCOUNT_LOCKED, CONFLICT when there is no secret
  // waiting. With the right code the new secret replaces the old one and the other sessions end.
  confirmTotp(
    session: SessionInfo,
    code: string,
    context: { origin: SessionOrigin },
  ): Promise<void>;
  listSessions(session: SessionInfo): Promise<SessionListItem[]>;
  // How many other sessions ended; nothing is recorded when there were none.
  revokeOtherSessions(session: SessionInfo, context: { origin: SessionOrigin }): Promise<number>;
}

export interface AccountServiceDeps {
  repository: UserRepository;
  auth: Pick<AuthService, 'startTotpEnrollment' | 'confirmTotpEnrollment'>;
  sessions: Pick<SessionsService, 'promote' | 'revoke' | 'revokeAllOfUser' | 'listActive'>;
  hasher: PasswordHasher;
  clock: Clock;
  activity: Pick<ActivityService, 'record'>;
}

const signInAgain = () => new AppError('UNAUTHORIZED', 'Sign in to continue');

export function createAccountService({
  repository,
  auth,
  sessions,
  hasher,
  clock,
  activity,
}: AccountServiceDeps): AccountService {
  const fail = createFailureRecorder({ repository, sessions, clock, activity });

  async function requireUser(session: SessionInfo) {
    const user = await repository.findById(session.userId);
    if (!user) {
      await sessions.revoke(session.id, 'user_missing');
      throw signInAgain();
    }
    return user;
  }

  const endOthers = (session: SessionInfo, reason: string) =>
    sessions.revokeAllOfUser(session.userId, { except: session.id, reason });

  return {
    async changePassword(session, newPassword, { origin }) {
      const user = await requireUser(session);

      if (await hasher.verify(user.passwordHash, newPassword)) {
        throw new AppError('PASSWORD_REUSED', 'The new password must differ from the current one');
      }

      const changed = await repository.changePassword(user.id, {
        previousHash: user.passwordHash,
        newHash: await hasher.hash(newPassword),
        now: clock.now(),
      });
      if (!changed) throw new AppError('CONFLICT', 'The password was changed in the meantime');

      const sessionsEnded = await endOthers(session, PASSWORD_CHANGED_REASON);
      const issued = await sessions.promote(session.id, 'active');
      await activity.record({
        actor: user.id,
        action: 'auth.password_changed',
        details: { sessionsEnded },
        ip: origin.ip,
      });
      if (!issued) throw signInAgain();
      return issued;
    },

    async startTotp(session) {
      const user = await requireUser(session);
      return auth.startTotpEnrollment(user.id, { replacePending: true });
    },

    async confirmTotp(session, code, { origin }) {
      const user = await requireUser(session);

      // A lock does not end the open sessions: it only stops the codes until it runs out.
      if (isLocked(user, clock.now())) throw lockedError(user.lockedUntil);

      const result = await auth.confirmTotpEnrollment(user.id, code);
      if (result === 'no_secret') {
        throw new AppError('CONFLICT', 'There is no new authenticator waiting for a code');
      }
      if (result === 'invalid') {
        return fail(user, 'code', origin, new AppError('INVALID_CODE', 'Wrong code'));
      }

      const sessionsEnded = await endOthers(session, TOTP_CHANGED_REASON);
      await activity.record({
        actor: user.id,
        action: 'auth.totp_changed',
        details: { sessionsEnded },
        ip: origin.ip,
      });
    },

    async listSessions(session) {
      const open = await sessions.listActive(session.userId);
      return open.map(({ id, createdAt, lastUsedAt, userAgent }) => ({
        id,
        current: id === session.id,
        createdAt: createdAt.toISOString(),
        lastUsedAt: lastUsedAt.toISOString(),
        ...describeUserAgent(userAgent),
      }));
    },

    async revokeOtherSessions(session, { origin }) {
      const count = await endOthers(session, REVOKED_BY_USER_REASON);
      if (count > 0) {
        await activity.record({
          actor: session.userId,
          action: 'auth.sessions_revoked',
          details: { count },
          ip: origin.ip,
        });
      }
      return count;
    },
  };
}
