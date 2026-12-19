import { AlertParams, AlertsResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { type AlertsService } from './service';

// Both people see the same list and either may mark the failure of the backup as seen. The POST
// goes through the CSRF protection of the app, like every route that changes something.
export function createAlertsRoutes({
  alerts,
}: {
  alerts: Pick<AlertsService, 'list' | 'acknowledge'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/alerts',
      { schema: { response: { 200: AlertsResponse } } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return { alerts: await alerts.list() };
      },
    );

    app.post(
      '/api/alerts/:id/ack',
      { schema: { params: AlertParams }, config: { permission: 'admin' } },
      async (request, reply) => {
        const { session } = request;
        // The protection of every route already refused a request with no session.
        if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
        await alerts.acknowledge(request.params.id, session.userId, request.ip);
        return reply.code(204).send();
      },
    );
    done();
  };
}
