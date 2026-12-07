import { request, type IncomingMessage } from 'node:http';

import {
  ContainerStatus,
  STOP_GRACE_SECONDS,
  type ContainerState,
  type ContainerStats,
  type LogLine,
  type LogsQuery,
  type PowerResult,
} from '@dz/shared/controller';
import { z } from 'zod';

import { CONTAINER_NAME_PATTERN } from './config';
import { parseDockerStateTime } from './docker-time';
import { ContainerError, type GameContainer } from './game-container';
import type { Logger } from './logger';
import { readLogLines } from './log-stream';
import { DockerStatsResponse, toContainerStats } from './stats';

// Pinned in the path so a Docker upgrade cannot change what these requests mean.
export const DOCKER_API_VERSION = 'v1.44';

type Operation = 'inspect' | 'stats' | 'start' | 'stop' | 'restart' | 'logs';

interface RequestSpec {
  readonly method: 'GET' | 'POST';
  readonly route: string;
  readonly query?: string;
  readonly timeoutMs: number;
}

// The whole set of requests this process can send to Docker. Nothing else builds a request.
// `stop` and `restart` answer only after the container stopped, so they outlast the grace period.
const DOCKER_REQUESTS: Readonly<Record<Operation, RequestSpec>> = Object.freeze({
  inspect: { method: 'GET', route: 'json', timeoutMs: 10_000 },
  stats: { method: 'GET', route: 'stats', query: 'stream=false', timeoutMs: 10_000 },
  start: { method: 'POST', route: 'start', timeoutMs: 30_000 },
  stop: {
    method: 'POST',
    route: 'stop',
    query: `t=${STOP_GRACE_SECONDS}`,
    timeoutMs: (STOP_GRACE_SECONDS + 20) * 1000,
  },
  restart: {
    method: 'POST',
    route: 'restart',
    query: `t=${STOP_GRACE_SECONDS}`,
    timeoutMs: (STOP_GRACE_SECONDS + 20) * 1000,
  },
  // The deadline applies only without `follow`: a followed log has no end by design.
  logs: {
    method: 'GET',
    route: 'logs',
    query: 'stdout=1&stderr=1&timestamps=1',
    timeoutMs: 30_000,
  },
});

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_LOGGED_MESSAGE_LENGTH = 300;

// Only these fields of Docker's inspect leave the controller: the rest holds the environment,
// mounts and command of the game container, which can carry passwords. Zod drops unknown keys.
const InspectResponse = z.object({
  State: z.object({
    Status: ContainerStatus,
    Running: z.boolean(),
    StartedAt: z.string(),
    FinishedAt: z.string(),
    ExitCode: z.int(),
    OOMKilled: z.boolean(),
  }),
  RestartCount: z.int().nonnegative(),
  Config: z.object({ Tty: z.boolean() }),
});

const DockerErrorBody = z.object({ message: z.string() });

export interface DockerGameContainerConfig {
  socketPath: string;
  containerName: string;
  logger: Logger;
}

interface Reply {
  status: number;
  body: Buffer;
}

interface Deadline {
  signal: AbortSignal;
  clear(): void;
}

function startDeadline(ms: number): Deadline {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

function toUnixSeconds(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new ContainerError('VALIDATION_ERROR', 'invalid since');
  return String(ms / 1000);
}

async function readBody(res: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      res.destroy();
      throw new ContainerError('DOCKER_ERROR', 'the Docker response is too large');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createDockerGameContainer({
  socketPath,
  containerName,
  logger,
}: DockerGameContainerConfig): GameContainer {
  if (!CONTAINER_NAME_PATTERN.test(containerName)) throw new Error('invalid container name');

  const containerPath = `/${DOCKER_API_VERSION}/containers/${encodeURIComponent(containerName)}`;

  function pathFor(operation: Operation, extraQuery?: string): string {
    const { route, query } = DOCKER_REQUESTS[operation];
    const joined = [query, extraQuery].filter(Boolean).join('&');
    return `${containerPath}/${route}${joined ? `?${joined}` : ''}`;
  }

  function open(operation: Operation, path: string, signal: AbortSignal): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      const req = request(
        { socketPath, method: DOCKER_REQUESTS[operation].method, path, agent: false, signal },
        resolve,
      );
      req.on('error', reject);
      req.end();
    });
  }

  function toContainerError(
    error: unknown,
    operation: Operation,
    deadline?: AbortSignal,
  ): ContainerError {
    if (error instanceof ContainerError) return error;
    if (deadline?.aborted) {
      return new ContainerError('DOCKER_TIMEOUT', 'Docker did not answer in time');
    }
    const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
    logger.warn('docker request failed', { operation, code });
    return new ContainerError('DOCKER_UNAVAILABLE', 'cannot reach Docker');
  }

  // The Docker message goes to the log only: the response to the API carries fixed text.
  function failure(operation: Operation, { status, body }: Reply): ContainerError {
    let message: string | undefined;
    try {
      message = DockerErrorBody.parse(JSON.parse(body.toString('utf8'))).message;
    } catch {
      message = undefined;
    }
    logger.warn('docker answered with an error', {
      operation,
      status,
      message: message?.slice(0, MAX_LOGGED_MESSAGE_LENGTH),
    });
    if (status === 404) return new ContainerError('CONTAINER_NOT_FOUND', 'container not found');
    return new ContainerError('DOCKER_ERROR', 'Docker answered with an error');
  }

  async function call(operation: Operation): Promise<Reply> {
    const deadline = startDeadline(DOCKER_REQUESTS[operation].timeoutMs);
    try {
      const res = await open(operation, pathFor(operation), deadline.signal);
      return { status: res.statusCode ?? 0, body: await readBody(res) };
    } catch (error) {
      throw toContainerError(error, operation, deadline.signal);
    } finally {
      deadline.clear();
    }
  }

  function parseJson<T>(schema: z.ZodType<T>, operation: Operation, body: Buffer): T {
    let value: unknown;
    try {
      value = JSON.parse(body.toString('utf8'));
    } catch {
      logger.warn('docker answered with invalid JSON', { operation });
      throw new ContainerError('DOCKER_ERROR', 'unexpected response from Docker');
    }
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    logger.warn('docker answered with an unexpected shape', {
      operation,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        code: issue.code,
      })),
    });
    throw new ContainerError('DOCKER_ERROR', 'unexpected response from Docker');
  }

  async function readContainer(): Promise<{ state: ContainerState; tty: boolean }> {
    const reply = await call('inspect');
    if (reply.status !== 200) throw failure('inspect', reply);
    const { State, RestartCount, Config } = parseJson(InspectResponse, 'inspect', reply.body);
    const startedAt = parseDockerStateTime(State.StartedAt);
    return {
      tty: Config.Tty,
      state: {
        status: State.Status,
        running: State.Running,
        startedAt,
        finishedAt: parseDockerStateTime(State.FinishedAt),
        // A running or never-started container has no exit code worth reporting.
        exitCode: State.Running || startedAt === null ? null : State.ExitCode,
        oomKilled: State.OOMKilled,
        restartCount: RestartCount,
        observedAt: new Date().toISOString(),
      },
    };
  }

  async function power(operation: 'start' | 'stop' | 'restart'): Promise<PowerResult> {
    const reply = await call(operation);
    if (reply.status === 204) return { changed: true };
    if (reply.status === 304) return { changed: false };
    throw failure(operation, reply);
  }

  function logsQuery({ tail, since, follow }: LogsQuery): string {
    const parts = [`tail=${tail}`, `follow=${follow ? 1 : 0}`];
    if (since !== undefined) parts.push(`since=${toUnixSeconds(since)}`);
    return parts.join('&');
  }

  async function* logs(query: LogsQuery, signal: AbortSignal): AsyncGenerator<LogLine> {
    if (signal.aborted) return;
    const { tty } = await readContainer();
    if (signal.aborted) return;

    const stop = new AbortController();
    const deadline = query.follow ? undefined : startDeadline(DOCKER_REQUESTS.logs.timeoutMs);
    const signals = [signal, stop.signal];
    if (deadline) signals.push(deadline.signal);
    try {
      const res = await open('logs', pathFor('logs', logsQuery(query)), AbortSignal.any(signals));
      if (res.statusCode !== 200) {
        throw failure('logs', { status: res.statusCode ?? 0, body: await readBody(res) });
      }
      yield* readLogLines(res as AsyncIterable<Buffer>, !tty);
    } catch (error) {
      if (signal.aborted) return;
      throw toContainerError(error, 'logs', deadline?.signal);
    } finally {
      // Ends the Docker request as soon as the consumer stops reading.
      stop.abort();
      deadline?.clear();
    }
  }

  return {
    async inspect() {
      return (await readContainer()).state;
    },

    async stats(): Promise<ContainerStats> {
      const { state } = await readContainer();
      if (!state.running) {
        throw new ContainerError('CONTAINER_NOT_RUNNING', 'the container is not running');
      }
      const reply = await call('stats');
      if (reply.status !== 200) throw failure('stats', reply);
      const response = parseJson(DockerStatsResponse, 'stats', reply.body);
      return toContainerStats(response, new Date().toISOString());
    },

    start: () => power('start'),
    stop: () => power('stop'),
    restart: () => power('restart'),
    logs,
  };
}
