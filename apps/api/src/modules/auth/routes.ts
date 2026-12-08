import { SessionResponse, type SessionState } from '@dz/shared';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type ActivityService } from '../activity';
import { clearSessionCookie } from './session-cookie';
import { type SessionsService } from './sessions';

export const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface AuthRoutesDeps {
  sessions: SessionsService;
  activity: Pick<ActivityService, 'record'>;
}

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
  return { state: 'active', user: { id: session.userId, username: session.username } };
}

export function createAuthRoutes({ sessions, activity }: AuthRoutesDeps): FastifyPluginCallbackZod {
  return (app, _options, done) => {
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

    done();
  };
}
