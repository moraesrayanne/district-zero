import { HealthResponse } from '@dz/shared';
import Fastify from 'fastify';
import { type Logger } from '../platform/logger';
import { ApiLogController } from './request-logging';

interface AppOptions {
  // Without a logger Fastify stays silent, which is what tests that do not look at logs want.
  logger?: Logger;
}

export function buildApp({ logger }: AppOptions = {}) {
  const app = Fastify({ loggerInstance: logger, logController: new ApiLogController() });

  app.get('/api/health', (): HealthResponse => HealthResponse.parse({ status: 'ok' }));

  return app;
}
