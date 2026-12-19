import { AutoShutdownResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { type AutoShutdownSettingsService } from './settings-service';

// Both people read and change it, with no password (the PRD asks for it only on the actions of
// AUT-07). The session and the CSRF header are checked by the protection of every route.
// The body has no schema here on purpose: a bad one must become AUTO_SHUTDOWN_INVALID, with the
// field and the reason, and not the generic VALIDATION_ERROR that Fastify would answer first.
export function createAutoShutdownRoutes({
  autoShutdown,
}: {
  autoShutdown: Pick<AutoShutdownSettingsService, 'state' | 'update'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/auto-shutdown',
      { schema: { response: { 200: AutoShutdownResponse } } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return autoShutdown.state();
      },
    );

    app.put(
      '/api/auto-shutdown',
      { schema: { response: { 200: AutoShutdownResponse } }, config: { permission: 'admin' } },
      async (request, reply) => {
        const { session } = request;
        if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
        await autoShutdown.update(session.userId, request.body, request.ip);
        void reply.header('cache-control', 'no-store');
        return autoShutdown.state();
      },
    );
    done();
  };
}
