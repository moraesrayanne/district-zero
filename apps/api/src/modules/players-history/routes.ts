import { PlayerHistoryPage, PlayerHistoryQuery } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type PlayerHistoryTimeline } from './timeline';

// Reads only, for whoever has a session (the protection of the app covers `/api`). The page has
// the name and the times of each visit: the repository does not even select anything else.
export function createPlayerHistoryRoutes({
  timeline,
}: {
  timeline: PlayerHistoryTimeline;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/players/history',
      { schema: { querystring: PlayerHistoryQuery, response: { 200: PlayerHistoryPage } } },
      async (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return timeline.list(request.query);
      },
    );
    done();
  };
}
