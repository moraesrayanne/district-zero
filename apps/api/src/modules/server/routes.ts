import { ServerState } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type Supervisor } from './supervisor';

// GET /api/server: the state the supervisor holds right now. A read only: it neither asks the
// controller nor changes anything.
export function createServerRoutes({
  supervisor,
}: {
  supervisor: Pick<Supervisor, 'state'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get('/api/server', { schema: { response: { 200: ServerState } } }, () =>
      supervisor.state(),
    );
    done();
  };
}
