import {
  InstalledModsResponse,
  WorkshopItemDetails,
  WorkshopParams,
  WorkshopSearchQuery,
  WorkshopSearchResult,
} from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { type ModsService } from './service';

// Reads only: the session is asked for by the protection of the app, like every route. The answer
// is not stored by the browser: it has a cache of its own in the service.
export function createModsRoutes({
  mods,
}: {
  mods: Pick<ModsService, 'search' | 'details' | 'listInstalled'>;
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

    done();
  };
}
