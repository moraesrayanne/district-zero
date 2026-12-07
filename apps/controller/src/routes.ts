import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  CONTROLLER_ERROR_STATUS,
  CONTROLLER_LOGS_CONTENT_TYPE,
  CONTROLLER_ROUTES,
  ContainerState,
  ContainerStats,
  ControllerError,
  type ControllerErrorCode,
  ControllerHealthResponse,
  LogLine,
  LogsQuery,
  PowerResult,
} from '@dz/shared/controller';
import { z } from 'zod';

import { ContainerError, type GameContainer } from './game-container';
import type { LogFields, Logger } from './logger';

export const MAX_OPEN_STREAMS = 4;

// How long GET /logs waits for the first line before it commits to a 200, so that an error
// raised while the stream opens (container not found) can still become a proper status.
const FIRST_LINE_WAIT_MS = 1000;

export interface RequestMeta {
  route: string;
}

interface JsonReply {
  kind: 'json';
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

interface StreamReply {
  kind: 'stream';
  lines: AsyncIterable<unknown>;
  release: () => void;
}

type Reply = JsonReply | StreamReply;

interface RouteContext {
  search: URLSearchParams;
  signal: AbortSignal;
}

interface Route {
  public?: true;
  run: (context: RouteContext) => Reply | Promise<Reply>;
}

export interface RouterOptions {
  container: GameContainer;
  authorize: (authorization: string | undefined) => boolean;
  logger: Logger;
  shutdownSignal: AbortSignal;
  maxStreams?: number;
}

function fail(
  code: ControllerErrorCode,
  message: string,
  headers?: Record<string, string>,
): JsonReply {
  return {
    kind: 'json',
    status: CONTROLLER_ERROR_STATUS[code],
    body: ControllerError.parse({ code, message }),
    headers,
  };
}

function routeKey({ method, path }: { method: string; path: string }): string {
  return `${method} ${path}`;
}

// The raw URL is split by hand: new URL() would resolve "/state/../start" to "/start" and read
// "//state" as a host, so a variation of a known path could reach a route.
function parseTarget(req: IncomingMessage): { key: string; search: URLSearchParams } {
  const url = req.url ?? '';
  const queryStart = url.indexOf('?');
  const path = queryStart === -1 ? url : url.slice(0, queryStart);
  const search = new URLSearchParams(queryStart === -1 ? '' : url.slice(queryStart + 1));
  return { key: routeKey({ method: req.method ?? '', path }), search };
}

function hasBody(req: IncomingMessage): boolean {
  if (req.headers['transfer-encoding'] !== undefined) return true;
  return Number(req.headers['content-length'] ?? 0) > 0;
}

function json(status: number, body: unknown): JsonReply {
  return { kind: 'json', status, body };
}

function noQuery(search: URLSearchParams): JsonReply | undefined {
  if (search.size === 0) return undefined;
  return fail('VALIDATION_ERROR', 'this route takes no query string');
}

function jsonRoute(
  schema: z.ZodType,
  call: () => Promise<unknown>,
  extra?: { public: true },
): Route {
  return {
    ...extra,
    run: async ({ search }) => noQuery(search) ?? json(200, schema.parse(await call())),
  };
}

function describeError(error: unknown): LogFields {
  if (error instanceof z.ZodError) {
    return {
      error: 'ZodError',
      issues: error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
    };
  }
  if (error instanceof Error) return { error: error.name, detail: error.message };
  return { error: 'unknown' };
}

function toErrorReply(error: unknown, logger: Logger): JsonReply {
  if (error instanceof ContainerError) {
    logger.warn('container error', { code: error.code });
    return fail(error.code, error.message);
  }
  logger.error('request failed', describeError(error));
  return fail('INTERNAL_ERROR', 'internal error');
}

function sendJson(res: ServerResponse, { status, body, headers }: JsonReply): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...headers,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('aborted');
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

async function withinTime<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, ms, undefined);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function encodeLine(value: unknown): string {
  return `${JSON.stringify(LogLine.parse(value))}\n`;
}

function drained(res: ServerResponse, signal: AbortSignal): Promise<void> {
  if (res.destroyed || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      res.off('drain', done);
      res.off('close', done);
      signal.removeEventListener('abort', done);
      resolve();
    };
    res.once('drain', done);
    res.once('close', done);
    signal.addEventListener('abort', done, { once: true });
  });
}

async function writeNdjson(
  res: ServerResponse,
  { lines, release }: StreamReply,
  signal: AbortSignal,
  logger: Logger,
): Promise<void> {
  const iterator = lines[Symbol.asyncIterator]();
  try {
    const first = iterator.next();
    const early = await withinTime(abortable(first, signal), FIRST_LINE_WAIT_MS);
    // Checked before the headers go out, so a line that breaks the contract is still a 500.
    let encoded = early?.done === false ? encodeLine(early.value) : undefined;
    res.writeHead(200, {
      'content-type': CONTROLLER_LOGS_CONTENT_TYPE,
      'cache-control': 'no-store',
    });
    res.flushHeaders();

    let step = early ?? (await abortable(first, signal));
    while (!step.done) {
      if (!res.write(encoded ?? encodeLine(step.value))) await drained(res, signal);
      encoded = undefined;
      step = await abortable(iterator.next(), signal);
    }
    res.end();
  } catch (error) {
    if (signal.aborted) {
      res.end();
      return;
    }
    if (!res.headersSent) throw error;
    logger.error('log stream failed', describeError(error));
    res.destroy();
  } finally {
    release();
    iterator.return?.().catch(() => undefined);
  }
}

export function createRouter({
  container,
  authorize,
  logger,
  shutdownSignal,
  maxStreams = MAX_OPEN_STREAMS,
}: RouterOptions) {
  let openStreams = 0;

  const routes = new Map<string, Route>([
    [
      routeKey(CONTROLLER_ROUTES.health),
      jsonRoute(ControllerHealthResponse, () => Promise.resolve({ status: 'ok' }), {
        public: true,
      }),
    ],
    [routeKey(CONTROLLER_ROUTES.state), jsonRoute(ContainerState, () => container.inspect())],
    [routeKey(CONTROLLER_ROUTES.stats), jsonRoute(ContainerStats, () => container.stats())],
    [routeKey(CONTROLLER_ROUTES.start), jsonRoute(PowerResult, () => container.start())],
    [routeKey(CONTROLLER_ROUTES.stop), jsonRoute(PowerResult, () => container.stop())],
    [routeKey(CONTROLLER_ROUTES.restart), jsonRoute(PowerResult, () => container.restart())],
    [
      routeKey(CONTROLLER_ROUTES.logs),
      {
        run: ({ search, signal }) => {
          const query = LogsQuery.safeParse(Object.fromEntries(search));
          if (!query.success) return fail('VALIDATION_ERROR', 'invalid query string');
          if (openStreams >= maxStreams)
            return fail('TOO_MANY_STREAMS', 'too many open log streams');

          openStreams += 1;
          let released = false;
          const release = () => {
            if (released) return;
            released = true;
            openStreams -= 1;
          };
          try {
            return { kind: 'stream', lines: container.logs(query.data, signal), release };
          } catch (error) {
            release();
            throw error;
          }
        },
      },
    ],
  ]);

  async function resolve(
    req: IncomingMessage,
    key: string,
    search: URLSearchParams,
    signal: AbortSignal,
  ): Promise<Reply> {
    const route = routes.get(key);
    if (!route?.public && !authorize(req.headers.authorization)) {
      return fail('UNAUTHORIZED', 'missing or invalid credentials', {
        'www-authenticate': 'Bearer',
      });
    }
    if (!route) return fail('NOT_FOUND', 'unknown route');
    if (hasBody(req)) return fail('VALIDATION_ERROR', 'this route takes no request body');
    return route.run({ search, signal });
  }

  return async function handle(
    req: IncomingMessage,
    res: ServerResponse,
    requestSignal: AbortSignal,
    meta: RequestMeta,
  ): Promise<void> {
    const { key, search } = parseTarget(req);
    if (routes.has(key)) meta.route = key;
    const stopSignal = AbortSignal.any([requestSignal, shutdownSignal]);
    try {
      const reply = await resolve(req, key, search, stopSignal);
      if (reply.kind === 'json') sendJson(res, reply);
      else await writeNdjson(res, reply, stopSignal, logger);
    } catch (error) {
      if (res.headersSent) {
        logger.error('request failed after headers', describeError(error));
        res.destroy();
        return;
      }
      sendJson(res, toErrorReply(error, logger));
    }
  };
}
