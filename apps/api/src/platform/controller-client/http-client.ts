import { AppError } from '../../core/errors/app-error';
import { type ControllerPort } from '../../modules/server/ports';
import {
  CONTROLLER_AUTH_HEADER,
  CONTROLLER_AUTH_SCHEME,
  CONTROLLER_ROUTES,
  CONTROLLER_TIMEOUTS_MS,
  ContainerState,
  ContainerStats,
  ControllerError,
  LogLine,
  PowerResult,
  type LogsQuery,
} from '@dz/shared/controller';
import { type z } from 'zod';
import { type Logger } from '../logger';

export interface HttpControllerClientOptions {
  url: string;
  secret: string;
  logger: Logger;
  timeoutsMs?: Partial<Record<keyof typeof CONTROLLER_TIMEOUTS_MS, number>>;
}

type Route = (typeof CONTROLLER_ROUTES)[keyof typeof CONTROLLER_ROUTES];

const UNAVAILABLE_MESSAGE = 'The controller is unavailable';

function unavailable(): AppError {
  return new AppError('CONTROLLER_UNAVAILABLE', UNAVAILABLE_MESSAGE);
}

// Only the kind of failure: a network error message can quote the URL, and the secret must not
// reach the log even by accident.
function failureReason(error: unknown): { reason: 'timeout' | 'network'; cause?: string } {
  if (error instanceof DOMException && error.name === 'TimeoutError') return { reason: 'timeout' };
  const cause = error instanceof Error ? error.cause : undefined;
  const code = cause instanceof Error && 'code' in cause ? cause.code : undefined;
  return typeof code === 'string' ? { reason: 'network', cause: code } : { reason: 'network' };
}

export function createHttpControllerClient(options: HttpControllerClientOptions): ControllerPort {
  const baseUrl = options.url.replace(/\/+$/, '');
  const timeouts = { ...CONTROLLER_TIMEOUTS_MS, ...options.timeoutsMs };
  const logger = options.logger.child({ component: 'controller-client' });
  const authorization = `${CONTROLLER_AUTH_SCHEME} ${options.secret}`;

  // Network failure, timeout and a bad status all end here with the same error for the caller;
  // the log keeps the difference. Nothing here retries: repeating a start or a stop blindly is
  // dangerous, so the caller decides.
  async function fetchRoute(
    operation: string,
    route: Route,
    signal: AbortSignal,
    query = '',
  ): Promise<Response> {
    try {
      return await fetch(`${baseUrl}${route.path}${query}`, {
        method: route.method,
        headers: { [CONTROLLER_AUTH_HEADER]: authorization, Accept: 'application/json' },
        // A redirect would carry the secret to wherever the response points.
        redirect: 'error',
        signal,
      });
    } catch (error) {
      logger.warn({ operation, ...failureReason(error) }, 'controller request failed');
      throw unavailable();
    }
  }

  async function describeFailure(operation: string, response: Response): Promise<void> {
    if (response.status === 401) {
      logger.error(
        { operation, status: 401 },
        'controller refused the credentials; check that DZ_CONTROLLER_SECRET matches the controller',
      );
      return;
    }
    const body = await response.json().catch(() => undefined);
    const parsed = ControllerError.safeParse(body);
    logger.warn(
      {
        operation,
        status: response.status,
        controllerCode: parsed.success ? parsed.data.code : undefined,
      },
      'controller answered with an error',
    );
  }

  async function parseBody<S extends z.ZodType>(
    operation: string,
    response: Response,
    schema: S,
  ): Promise<z.output<S>> {
    const body: unknown = await response.json().catch(() => undefined);
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    logger.error(
      { operation, fields: parsed.error.issues.map((issue) => issue.path.join('.')) },
      'controller response does not match the contract',
    );
    throw unavailable();
  }

  async function call<S extends z.ZodType>(
    operation: string,
    route: Route,
    timeoutMs: number,
    schema: S,
  ): Promise<z.output<S>> {
    const response = await fetchRoute(operation, route, AbortSignal.timeout(timeoutMs));
    if (response.ok) return parseBody(operation, response, schema);
    await describeFailure(operation, response);
    throw unavailable();
  }

  async function getStats(): Promise<ContainerStats | null> {
    const operation = 'stats';
    const response = await fetchRoute(
      operation,
      CONTROLLER_ROUTES.stats,
      AbortSignal.timeout(timeouts.default),
    );
    if (response.ok) return parseBody(operation, response, ContainerStats);

    const body: unknown = await response.json().catch(() => undefined);
    const error = ControllerError.safeParse(body);
    if (response.status === 409 && error.success && error.data.code === 'CONTAINER_NOT_RUNNING') {
      return null;
    }
    logger.warn({ operation, status: response.status }, 'controller answered with an error');
    throw unavailable();
  }

  async function* streamLogs(query: LogsQuery, abort: AbortController): AsyncGenerator<LogLine> {
    const operation = 'logs';
    const params = new URLSearchParams({ tail: String(query.tail), follow: String(query.follow) });
    if (query.since !== undefined) params.set('since', query.since);

    // The deadline covers the answer; a followed stream has no end by design.
    const deadline = setTimeout(
      () => abort.abort(new DOMException('', 'TimeoutError')),
      timeouts.default,
    );
    try {
      const response = await fetchRoute(
        operation,
        CONTROLLER_ROUTES.logs,
        abort.signal,
        `?${params.toString()}`,
      );
      if (query.follow) clearTimeout(deadline);
      if (!response.ok || response.body === null) {
        await describeFailure(operation, response);
        throw unavailable();
      }
      yield* readLines(response.body);
    } finally {
      clearTimeout(deadline);
      abort.abort();
    }
  }

  async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<LogLine> {
    const decoder = new TextDecoder();
    let pending = '';
    try {
      for await (const chunk of body) {
        pending += decoder.decode(chunk, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) if (line !== '') yield parseLogLine(line);
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.warn({ operation: 'logs', ...failureReason(error) }, 'controller stream failed');
      throw unavailable();
    }
    pending += decoder.decode();
    if (pending !== '') yield parseLogLine(pending);
  }

  function parseLogLine(line: string): LogLine {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      value = undefined;
    }
    const parsed = LogLine.safeParse(value);
    if (parsed.success) return parsed.data;
    logger.error({ operation: 'logs' }, 'controller sent a log line outside the contract');
    throw unavailable();
  }

  function logs(query: LogsQuery): AsyncIterable<LogLine> {
    return {
      [Symbol.asyncIterator]() {
        const abort = new AbortController();
        const lines = streamLogs(query, abort);
        let closed = false;

        const silenceAbort = async (read: () => Promise<IteratorResult<LogLine>>) => {
          try {
            return await read();
          } catch (error) {
            // Abandoning the iterator aborts a read that may be pending: that is not a failure.
            if (closed) return { done: true as const, value: undefined };
            throw error;
          }
        };

        return {
          next: () => silenceAbort(() => lines.next()),
          // Aborting first lets a read that is waiting for the next line end right away.
          return: () => {
            closed = true;
            abort.abort();
            return silenceAbort(() => lines.return(undefined));
          },
        };
      },
    };
  }

  return {
    getState: () => call('state', CONTROLLER_ROUTES.state, timeouts.default, ContainerState),
    getStats,
    start: () => call('start', CONTROLLER_ROUTES.start, timeouts.start, PowerResult),
    stop: () => call('stop', CONTROLLER_ROUTES.stop, timeouts.stop, PowerResult),
    restart: () => call('restart', CONTROLLER_ROUTES.restart, timeouts.restart, PowerResult),
    logs,
  };
}
