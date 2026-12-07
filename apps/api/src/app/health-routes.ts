import { HealthResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

export const healthRoutes: FastifyPluginCallbackZod = (app, _options, done) => {
  app.get('/api/health', { schema: { response: { 200: HealthResponse } } }, () => ({
    status: 'ok' as const,
  }));
  done();
};
