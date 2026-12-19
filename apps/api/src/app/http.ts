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
import { sessionProtection, type ProtectionDeps } from './session-protection';
import { trustFirstHop } from './trust-proxy';

// Rules that hold for every route of every module:
// - A GET never changes state on the server (no write, no queue, no "touch"): the CSRF check
//   skips it, and a link or an image on another site can fire one.
// - Without `config.access`, a route needs an `active` session; `public` is the exception and a
//   route says so in its own options.

export const BODY_LIMIT_BYTES = 100 * 1024;

export type RoutePlugin = FastifyPluginAsyncZod | FastifyPluginCallbackZod;

export interface AppDeps {
  // Without a logger Fastify stays silent, which is what tests that do not look at logs want.
  logger?: Logger;
  routes?: readonly RoutePlugin[];
  // The session and CSRF protection of every route. Only tests of a single route leave it out;
  // the composition root always passes it, and its test walks every route to prove it.
  protection?: ProtectionDeps;
}

export function buildApp({ logger, routes = [], protection }: AppDeps = {}) {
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

  app.decorateRequest('session', null);
  app.decorateRequest('sessionExpired', false);

  if (protection) app.register(sessionProtection, protection);

  app.register(healthRoutes);
  for (const plugin of routes) app.register(plugin);

  return app;
}
