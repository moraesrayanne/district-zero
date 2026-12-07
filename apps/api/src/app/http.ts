import { HealthResponse } from "@dz/shared";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";

/**
 * Builds the HTTP app without listening, so tests can call `app.inject()`.
 */
export function buildApp(options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify(options);

  app.get("/api/health", async (): Promise<HealthResponse> => HealthResponse.parse({ status: "ok" }));

  return app;
}
