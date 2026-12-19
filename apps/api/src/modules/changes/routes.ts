import {
  DiscardAllResponse,
  PendingChangesResponse,
  UndoBody,
  UndoPreviewResponse,
  UndoResponse,
} from '@dz/shared';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../core/errors/app-error';
import { type PasswordConfirmation } from '../auth';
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
  passwordConfirmation,
}: {
  changes: Pick<ChangesService, 'list' | 'discard' | 'discardAll' | 'undoPreview' | 'undo'>;
  passwordConfirmation: Pick<PasswordConfirmation, 'requirePasswordConfirmation'>;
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

    app.delete(
      '/api/changes/:id',
      { schema: { params: ChangeParams }, config: { permission: 'admin' } },
      async (request, reply) => {
        await changes.discard(request.params.id, userOf(request));
        return reply.code(204).send();
      },
    );

    app.post(
      '/api/changes/discard-all',
      { schema: { response: { 200: DiscardAllResponse } }, config: { permission: 'admin' } },
      async (request) => ({ discarded: await changes.discardAll(userOf(request)) }),
    );

    // What the screen of the failure shows before asking for the password: no password here.
    app.get(
      '/api/changes/undo',
      { schema: { response: { 200: UndoPreviewResponse } } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return changes.undoPreview();
      },
    );

    // The password is checked (and taken out of the body) before the handler, before anything else
    // is looked at: a wrong one is INVALID_PASSWORD, never UNAUTHORIZED.
    app.post(
      '/api/changes/undo',
      {
        schema: { body: UndoBody, response: { 202: UndoResponse } },
        preHandler: passwordConfirmation.requirePasswordConfirmation(),
        config: { permission: 'any' },
      },
      async (request, reply) => {
        const result = await changes.undo(userOf(request), request.ip);
        return reply.code(202).send(result);
      },
    );
    done();
  };
}
