import { WorldChangesBody, WorldChangesResponse, WorldResponse } from '@dz/shared';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../core/errors/app-error';
import { type WorldService } from './service';

function userOf(request: FastifyRequest) {
  const { session } = request;
  // The protection of every route already refused a request with no session.
  if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
  return { kind: 'user', id: session.userId, name: session.username } as const;
}

// Both go through the protection of the app (session and CSRF) like every route; saving asks for no
// password (the PRD only asks for it in the sensitive actions). The answers are never stored by the
// browser: they are the file as it is now. The API does not tell the device.
export function createWorldRoutes({
  world,
}: {
  world: Pick<WorldService, 'getWorld' | 'saveChanges'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/world',
      { schema: { querystring: z.strictObject({}), response: { 200: WorldResponse } } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return world.getWorld();
      },
    );

    app.post(
      '/api/world/changes',
      {
        schema: { body: WorldChangesBody, response: { 200: WorldChangesResponse } },
        config: { permission: 'admin' },
      },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return world.saveChanges({ actor: userOf(request), ip: request.ip, request: request.body });
      },
    );

    done();
  };
}
