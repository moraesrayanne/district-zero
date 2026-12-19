import { createServer, type Server } from 'node:http';

import { digestSecret, isAuthorized } from './auth';
import type { GameContainer } from './game-container';
import type { Logger } from './logger';
import { createRouter, type RequestMeta } from './routes';

export const HEADERS_TIMEOUT_MS = 10_000;
export const REQUEST_TIMEOUT_MS = 15_000;
export const MAX_CONNECTIONS = 32;

export interface ControllerServerOptions {
  container: GameContainer;
  secret: string;
  logger: Logger;
}

export interface ControllerServer {
  server: Server;
  close(): Promise<void>;
}

export function createControllerServer({
  container,
  secret,
  logger,
}: ControllerServerOptions): ControllerServer {
  const secretDigest = digestSecret(secret);
  const shutdown = new AbortController();
  const handle = createRouter({
    container,
    authorize: (authorization) => isAuthorized(authorization, secretDigest),
    logger,
    shutdownSignal: shutdown.signal,
  });

  // The timeouts bound how long a client may take to send the request, not how long the
  // answer takes, so a 120 s stop is unaffected.
  const server = createServer(
    { headersTimeout: HEADERS_TIMEOUT_MS, requestTimeout: REQUEST_TIMEOUT_MS },
    (req, res) => {
      const startedAt = performance.now();
      const requestAbort = new AbortController();
      const meta: RequestMeta = { route: 'unmatched' };

      // A write error on one connection must not take the process or the other streams down.
      req.on('error', () => undefined);
      res.on('error', () => undefined);
      res.on('close', () => {
        requestAbort.abort();
        const status = res.statusCode;
        const level = meta.route === 'GET /health' ? 'debug' : status >= 400 ? 'warn' : 'info';
        logger[level]('request', {
          method: req.method,
          route: meta.route,
          status,
          durationMs: Math.round(performance.now() - startedAt),
        });
      });

      void handle(req, res, requestAbort.signal, meta);
    },
  );
  server.maxConnections = MAX_CONNECTIONS;

  let closing: Promise<void> | undefined;

  return {
    server,
    close: () => {
      closing ??= new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        shutdown.abort();
        server.closeIdleConnections();
      });
      return closing;
    },
  };
}
