import {
  FirstAccessPasswordBody,
  FirstAccessPasswordResponse,
  FirstAccessTotpConfirmBody,
  FirstAccessTotpConfirmResponse,
  FirstAccessTotpResponse,
  LoginBody,
  LoginResponse,
  SessionResponse,
  TotpBody,
  TotpResponse,
  type SessionState,
} from '@dz/shared';
import rateLimit from '@fastify/rate-limit';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { type ActivityService } from '../activity';
import { type FirstAccessService } from './first-access-service';
import { type LoginService } from './login-service';
import { clearSessionCookie, setSessionCookie } from './session-cookie';
import { type SessionOrigin, type SessionsService } from './sessions';

export const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

// Per IP, on the routes where someone can guess: it slows down whoever tries many names, which
// the lock of a single account does not (the lock counts per account).
export const AUTH_RATE_LIMIT = { max: 10, timeWindowMs: 60 * 1000 } as const;

export interface AuthRoutesDeps {
  sessions: SessionsService;
  login: LoginService;
  firstAccess: FirstAccessService;
  activity: Pick<ActivityService, 'record'>;
}

// The first-access routes are covered by prefix, so nobody has to remember to opt in.
function isRateLimited(url: string): boolean {
  const path = url.split('?')[0] ?? url;
  return (
    path === '/api/auth/login' ||
    path === '/api/auth/totp' ||
    path.startsWith('/api/auth/first-access/')
  );
}

const originOf = (request: FastifyRequest): SessionOrigin => ({
  ip: request.ip,
  userAgent: request.headers['user-agent'],
});

// Never an answer of 401: the web app asks this on every load to know which screen to show.
async function stateOf(
  { session, sessionExpired }: Pick<FastifyRequest, 'session' | 'sessionExpired'>,
  sessions: SessionsService,
): Promise<SessionState> {
  if (!session)
    return sessionExpired ? { state: 'anonymous', reason: 'expired' } : { state: 'anonymous' };
  if (session.stage === 'totp_required') return { state: 'totp_required' };
  if (session.stage === 'first_access') {
    return { state: 'first_access', step: await sessions.firstAccessStep(session.userId) };
  }
  return {
    state: 'active',
    user: { id: session.userId, username: session.username, role: session.role },
  };
}

// The service ended the session in these two cases; the browser stops carrying it.
const endsSession = (error: unknown) =>
  error instanceof AppError && (error.code === 'ACCOUNT_LOCKED' || error.code === 'UNAUTHORIZED');

export function createAuthRoutes({
  sessions,
  login,
  firstAccess,
  activity,
}: AuthRoutesDeps): FastifyPluginAsyncZod {
  return async (app) => {
    // In memory: there is one API process (ADR-0002), and a restart only gives a clean slate.
    // Registered before the routes, because the plugin hooks the routes that come after it.
    await app.register(rateLimit, {
      max: AUTH_RATE_LIMIT.max,
      timeWindow: AUTH_RATE_LIMIT.timeWindowMs,
      allowList: (request) => !isRateLimited(request.url),
      errorResponseBuilder: () =>
        new AppError('RATE_LIMITED', 'Too many requests, try again in a minute'),
    });

    const cleanUp = async () => {
      try {
        const removed = await sessions.deleteStale();
        if (removed > 0) app.log.info({ removed }, 'stale sessions removed');
      } catch (error) {
        app.log.error({ err: error }, 'could not remove the stale sessions');
      }
    };

    // On start and then once a day; a restart before the 24 h only repeats the work.
    app.addHook('onReady', cleanUp);
    const timer = setInterval(() => void cleanUp(), CLEANUP_INTERVAL_MS);
    timer.unref();
    app.addHook('preClose', () => clearInterval(timer));

    app.get(
      '/api/auth/session',
      { config: { access: 'public' }, schema: { response: { 200: SessionResponse } } },
      (request) => stateOf(request, sessions),
    );

    app.post(
      '/api/auth/login',
      {
        config: { access: 'public' },
        schema: { body: LoginBody, response: { 200: LoginResponse } },
      },
      async (request, reply) => {
        const { next, session } = await login.login(request.body, {
          origin: originOf(request),
          replaces: request.session?.id,
        });
        setSessionCookie(reply, session);
        return { next };
      },
    );

    app.post(
      '/api/auth/totp',
      {
        config: { access: 'totp_required' },
        schema: { body: TotpBody, response: { 200: TotpResponse } },
      },
      async (request, reply): Promise<SessionState> => {
        const { session } = request;
        if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');

        try {
          const result = await login.completeLogin(session, request.body.code, {
            origin: originOf(request),
          });
          setSessionCookie(reply, result.session);
          return { state: 'active', user: result.user };
        } catch (error) {
          if (endsSession(error)) clearSessionCookie(reply);
          throw error;
        }
      },
    );

    app.post(
      '/api/auth/first-access/password',
      {
        config: { access: 'first_access' },
        schema: { body: FirstAccessPasswordBody, response: { 200: FirstAccessPasswordResponse } },
      },
      async (request, reply): Promise<SessionState> => {
        const { session } = request;
        if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');

        try {
          await firstAccess.changePassword(session, request.body.newPassword);
        } catch (error) {
          if (endsSession(error)) clearSessionCookie(reply);
          throw error;
        }
        return { state: 'first_access', step: 'totp' };
      },
    );

    // A POST because it may create the pending secret; the secret is in no other answer.
    app.post(
      '/api/auth/first-access/totp',
      {
        config: { access: 'first_access' },
        schema: { response: { 200: FirstAccessTotpResponse } },
      },
      async (request, reply) => {
        const { session } = request;
        if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');

        // The answer carries the secret: no browser or proxy may keep a copy.
        void reply.header('cache-control', 'no-store');
        try {
          return await firstAccess.startTotp(session);
        } catch (error) {
          if (endsSession(error)) clearSessionCookie(reply);
          throw error;
        }
      },
    );

    app.post(
      '/api/auth/first-access/totp/confirm',
      {
        config: { access: 'first_access' },
        schema: {
          body: FirstAccessTotpConfirmBody,
          response: { 200: FirstAccessTotpConfirmResponse },
        },
      },
      async (request, reply): Promise<SessionState> => {
        const { session } = request;
        if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');

        try {
          const result = await firstAccess.confirmTotp(session, request.body.code, {
            origin: originOf(request),
          });
          setSessionCookie(reply, result.session);
          return { state: 'active', user: result.user };
        } catch (error) {
          if (endsSession(error)) clearSessionCookie(reply);
          throw error;
        }
      },
    );

    // Public on purpose: leaving must work for any cookie, even one that no longer opens the API.
    app.post('/api/auth/logout', { config: { access: 'public' } }, async (request, reply) => {
      const { session } = request;
      if (session) {
        await sessions.revoke(session.id, 'logout');
        if (session.stage === 'active') {
          await activity.record({ actor: session.userId, action: 'auth.logout', ip: request.ip });
        }
      }
      clearSessionCookie(reply);
      return reply.code(204).send();
    });
  };
}
