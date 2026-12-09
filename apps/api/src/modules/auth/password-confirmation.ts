import { type preHandlerAsyncHookHandler } from 'fastify';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type ActivityService } from '../activity';
import { createFailureRecorder, isLocked, lockedError } from './lockout';
import { type PasswordHasher } from './ports';
import { type UserRepository } from './repository';
import { type SessionsService } from './sessions';

// Per IP, on every route that asks for the password again: the same limit as the login routes.
export const CONFIRMATION_RATE_LIMIT = { max: 10, windowMs: 60 * 1000 } as const;

export interface PasswordConfirmation {
  // Throws AppError: INVALID_PASSWORD (403, one failure counted with the login's), ACCOUNT_LOCKED
  // (423, the password is not even checked) or RATE_LIMITED (429). Never UNAUTHORIZED: the
  // global notice of the web app would take it for a lost session.
  confirmPassword(input: { userId: number; password: string; ip?: string }): Promise<void>;
  // The `preHandler` of a sensitive route (AUT-07). It runs after the protection of the session
  // and the validation of the body (which has `password`, see `withPasswordConfirmation`), and
  // takes `password` out of the body, so the handler never receives it:
  //   app.post(path, { schema, preHandler: confirmation.requirePasswordConfirmation() }, handler)
  requirePasswordConfirmation(): preHandlerAsyncHookHandler;
}

export interface PasswordConfirmationDeps {
  repository: Pick<UserRepository, 'findById' | 'registerFailedAttempt' | 'clearFailedAttempts'>;
  hasher: Pick<PasswordHasher, 'verify'>;
  sessions: Pick<SessionsService, 'revoke'>;
  clock: Clock;
  activity: Pick<ActivityService, 'record'>;
}

export const wrongPassword = () => new AppError('INVALID_PASSWORD', 'Wrong password');

// The hook for any way of confirming: the real one and the fake of the tests of other modules.
export function passwordpreHandlerAsyncHookHandler(
  confirmPassword: PasswordConfirmation['confirmPassword'],
): preHandlerAsyncHookHandler {
  return async (request) => {
    const { session } = request;
    const body = request.body as Record<string, unknown> | null | undefined;
    const password = body?.password;
    // The schema of the route (withPasswordConfirmation) already refuses a body without it.
    if (!session || typeof password !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'The password is required');
    }
    await confirmPassword({ userId: session.userId, password, ip: request.ip });
    delete body?.password;
  };
}

// A counter of attempts per IP in a fixed window, in memory (there is one API process, ADR-0002).
function createIpLimiter(clock: Clock) {
  const windows = new Map<string, { resetAt: number; count: number }>();
  return function hit(ip: string) {
    const now = clock.now().getTime();
    for (const [key, window] of windows) if (window.resetAt <= now) windows.delete(key);
    const window = windows.get(ip) ?? { resetAt: now + CONFIRMATION_RATE_LIMIT.windowMs, count: 0 };
    window.count += 1;
    windows.set(ip, window);
    if (window.count > CONFIRMATION_RATE_LIMIT.max) {
      throw new AppError('RATE_LIMITED', 'Too many requests, try again in a minute');
    }
  };
}

export function createPasswordConfirmation({
  repository,
  hasher,
  sessions,
  clock,
  activity,
}: PasswordConfirmationDeps): PasswordConfirmation {
  const fail = createFailureRecorder({ repository, sessions, clock, activity });
  const hit = createIpLimiter(clock);

  async function confirmPassword({
    userId,
    password,
    ip,
  }: Parameters<PasswordConfirmation['confirmPassword']>[0]) {
    if (ip !== undefined) hit(ip);

    const user = await repository.findById(userId);
    // A session of an account that is gone is not a lost session here: the protection ends it.
    if (!user) throw wrongPassword();

    // A lock does not end the open sessions: it only stops new confirmations and new logins.
    if (isLocked(user, clock.now())) throw lockedError(user.lockedUntil);

    if (!(await hasher.verify(user.passwordHash, password))) {
      return fail(user, 'confirmation', { ip }, wrongPassword());
    }
    await repository.clearFailedAttempts(user.id, clock.now());
  }

  return {
    confirmPassword,
    requirePasswordConfirmation: () => passwordpreHandlerAsyncHookHandler(confirmPassword),
  };
}

export interface FakePasswordConfirmation extends PasswordConfirmation {
  // Every call that reached the check, with what it was given.
  readonly calls: { userId: number; password: string; ip: string | undefined }[];
}

// For the tests of the modules that use the confirmation (mods, pending changes): accepts one
// password, refuses the others with INVALID_PASSWORD, and keeps no state about the accounts.
export function createFakePasswordConfirmation(
  correctPassword = 'correct-password',
): FakePasswordConfirmation {
  const calls: FakePasswordConfirmation['calls'] = [];
  function confirmPassword({
    userId,
    password,
    ip,
  }: Parameters<PasswordConfirmation['confirmPassword']>[0]) {
    calls.push({ userId, password, ip });
    return password === correctPassword ? Promise.resolve() : Promise.reject(wrongPassword());
  }
  return {
    calls,
    confirmPassword,
    requirePasswordConfirmation: () => passwordpreHandlerAsyncHookHandler(confirmPassword),
  };
}
