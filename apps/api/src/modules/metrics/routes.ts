import { MetricsCurrentResponse, MetricsHistoryQuery, MetricsHistoryResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type History } from './history';

// Reads only, from the database: asking often costs nothing. The numbers change every 5 s, so no
// cache keeps them.
export function createMetricsRoutes({ history }: { history: History }): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get(
      '/api/metrics/current',
      { schema: { response: { 200: MetricsCurrentResponse } } },
      (_request, reply) => {
        void reply.header('cache-control', 'no-store');
        return { sample: history.current() };
      },
    );

    app.get(
      '/api/metrics/history',
      { schema: { querystring: MetricsHistoryQuery, response: { 200: MetricsHistoryResponse } } },
      (request, reply) => {
        void reply.header('cache-control', 'no-store');
        return history.history(request.query.range);
      },
    );
    done();
  };
}
