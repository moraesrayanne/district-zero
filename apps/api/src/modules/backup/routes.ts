import { BackupsResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type BackupRunsService } from './runs-service';

// Read only: both people see the same list. It has no event of its own; the screen reads it again
// when the `alerts` event arrives, which the same backup service feeds.
export function createBackupRoutes({
  runs,
}: {
  runs: BackupRunsService;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/backups',
      { schema: { response: { 200: BackupsResponse } } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return runs.list();
      },
    );
    done();
  };
}
