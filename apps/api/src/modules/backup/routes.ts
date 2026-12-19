import { BackupRequestBody, BackupRequestResponse, BackupsResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { type BackupRequestService } from './request-service';
import { type BackupRunsService } from './runs-service';

// The list is the same for both people. It has no event of its own; the screen reads it again
// when the `alerts` event arrives, which the same backup service feeds.
export function createBackupRoutes({
  runs,
  requests,
}: {
  runs: BackupRunsService;
  requests: Pick<BackupRequestService, 'request'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/backups',
      { schema: { response: { 200: BackupsResponse } }, config: { permission: 'admin' } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return runs.list();
      },
    );

    app.post(
      '/api/backups',
      {
        schema: { body: BackupRequestBody, response: { 202: BackupRequestResponse } },
        config: { permission: 'admin' },
      },
      async (request, reply) => {
        const { session } = request;
        if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
        const accepted = await requests.request({ id: session.userId, ip: request.ip });
        return reply.code(202).send(accepted);
      },
    );
    done();
  };
}
