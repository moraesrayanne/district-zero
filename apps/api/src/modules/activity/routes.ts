import { ActivityPage, ActivityQuery } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type ActivityTimeline } from './timeline';

// Reads only, for whoever has a session (the protection of the app covers `/api`). The page has
// no IP: the repository does not even select it.
export function createActivityRoutes({
  timeline,
}: {
  timeline: ActivityTimeline;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/activity',
      { schema: { querystring: ActivityQuery, response: { 200: ActivityPage } } },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return timeline.list(request.query);
      },
    );
    done();
  };
}
