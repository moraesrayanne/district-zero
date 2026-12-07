import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type FastifyPluginAsyncZod,
  type FastifyPluginCallbackZod,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { type Logger } from '../platform/logger';
import { handleError, handleNotFound } from './errors';
import { healthRoutes } from './health-routes';
import { ApiLogController } from './request-logging';
import { trustFirstHop } from './trust-proxy';

export const BODY_LIMIT_BYTES = 100 * 1024;

export type RoutePlugin = FastifyPluginAsyncZod | FastifyPluginCallbackZod;

export interface AppDeps {
  // Without a logger Fastify stays silent, which is what tests that do not look at logs want.
  logger?: Logger;
  routes?: readonly RoutePlugin[];
}

export function buildApp({ logger, routes = [] }: AppDeps = {}) {
  const app = Fastify({
    loggerInstance: logger,
    logController: new ApiLogController(),
    bodyLimit: BODY_LIMIT_BYTES,
    // Trust only the first hop (Caddy; see trust-proxy.ts), so request.ip is the browser's address and a forged
    // X-Forwarded-For from the client is ignored.
    trustProxy: trustFirstHop,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(handleError);
  app.setNotFoundHandler(handleNotFound);

  // JSON only: with text/plain accepted, another site could submit a "simple" cross-origin form
  // post that the browser sends without a preflight (CSRF, architecture section 8).
  app.removeContentTypeParser('text/plain');

  app.register(healthRoutes);
  for (const plugin of routes) app.register(plugin);

  return app;
}
