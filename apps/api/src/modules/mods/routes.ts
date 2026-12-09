import {
  InstallCheckResponse,
  InstallModRequest,
  InstallModResponse,
  InstalledModsResponse,
  RemovalCheckResponse,
  RemoveModRequest,
  RemoveModResponse,
  WorkshopItemDetails,
  WorkshopParams,
  WorkshopSearchQuery,
  WorkshopSearchResult,
} from '@dz/shared';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../../core/errors/app-error';
import { type PasswordConfirmation } from '../auth';
import { type ModsService } from './service';

function userOf(request: FastifyRequest) {
  const { session } = request;
  // The protection of every route already refused a request with no session.
  if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
  return { kind: 'user', id: session.userId, name: session.username } as const;
}

// Reads only: the session is asked for by the protection of the app, like every route. The answer
// is not stored by the browser: it has a cache of its own in the service.
export function createModsRoutes({
  mods,
  passwordConfirmation,
}: {
  mods: Pick<
    ModsService,
    | 'search'
    | 'details'
    | 'listInstalled'
    | 'checkInstall'
    | 'installMod'
    | 'checkRemoval'
    | 'removeMod'
  >;
  passwordConfirmation: Pick<PasswordConfirmation, 'requirePasswordConfirmation'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/mods',
      { schema: { querystring: z.strictObject({}), response: { 200: InstalledModsResponse } } },
      async (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return mods.listInstalled();
      },
    );

    // The change goes through the protection of the app (session and CSRF) like every other that
    // changes something; the service decides between writing now and leaving it pending.
    app.post(
      '/api/mods',
      { schema: { body: InstallModRequest, response: { 200: InstallModResponse } } },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return mods.installMod({ actor: userOf(request), ip: request.ip, request: request.body });
      },
    );

    app.get(
      '/api/mods/workshop',
      { schema: { querystring: WorkshopSearchQuery, response: { 200: WorkshopSearchResult } } },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return mods.search(request.query);
      },
    );

    app.get(
      '/api/mods/workshop/:workshopId',
      { schema: { params: WorkshopParams, response: { 200: WorkshopItemDetails } } },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return mods.details(request.params.workshopId);
      },
    );

    app.get(
      '/api/mods/workshop/:workshopId/install-check',
      { schema: { params: WorkshopParams, response: { 200: InstallCheckResponse } } },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return mods.checkInstall(request.params.workshopId, userOf(request).id);
      },
    );

    // What the window of the removal tells before the password is asked: nothing here is an
    // authorization, the removal checks everything again.
    app.get(
      '/api/mods/:workshopId/removal-check',
      { schema: { params: WorkshopParams, response: { 200: RemovalCheckResponse } } },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return mods.checkRemoval(request.params.workshopId);
      },
    );

    // The password is checked (and taken out of the body) before the handler: a wrong one is
    // INVALID_PASSWORD, never UNAUTHORIZED.
    app.post(
      '/api/mods/:workshopId/remove',
      {
        schema: {
          params: WorkshopParams,
          body: RemoveModRequest,
          response: { 200: RemoveModResponse },
        },
        preHandler: passwordConfirmation.requirePasswordConfirmation(),
      },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return mods.removeMod({
          actor: userOf(request),
          ip: request.ip,
          workshopId: request.params.workshopId,
        });
      },
    );

    done();
  };
}
