import { DiscardAllResponse, PendingChangesResponse } from '@dz/shared';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../core/errors/app-error';
import { type ChangesService } from './service';

const ChangeParams = z.object({ id: z.coerce.number().int().positive() });

function userOf(request: FastifyRequest) {
  const { session } = request;
  // The protection of every route already refused a request with no session.
  if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
  return { kind: 'user', id: session.userId, name: session.username } as const;
}

// Both people may discard the pending changes of either (PRD 4): the Atividade keeps who did.
// The ones that change state go through the CSRF protection of the app, like every other.
export function createChangesRoutes({
  changes,
}: {
  changes: Pick<ChangesService, 'list' | 'discard' | 'discardAll'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/changes',
      { schema: { response: { 200: PendingChangesResponse } } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return { pending: await changes.list() };
      },
    );

    app.delete('/api/changes/:id', { schema: { params: ChangeParams } }, async (request, reply) => {
      await changes.discard(request.params.id, userOf(request));
      return reply.code(204).send();
    });

    app.post(
      '/api/changes/discard-all',
      { schema: { response: { 200: DiscardAllResponse } } },
      async (request) => ({ discarded: await changes.discardAll(userOf(request)) }),
    );
    done();
  };
}
