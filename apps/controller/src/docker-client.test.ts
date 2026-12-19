import {
  ContainerState,
  ContainerStats,
  type LogLine,
  type LogsQuery,
} from '@dz/shared/controller';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDockerGameContainer, DOCKER_API_VERSION } from './docker-client';
import { ContainerError, type GameContainer } from './game-container';
import { captureLogger } from './test-support/capture-logger';
import { TEST_CONTAINER } from './test-support/constants';
import {
  inspectResponse,
  logFrame,
  SECRET_ENV_VALUE,
  statsResponse,
} from './test-support/docker-fixtures';
import {
  reply,
  startFakeDocker,
  temporarySocketPath,
  type FakeDockerHandler,
} from './test-support/fake-docker';

const BASE = `/${DOCKER_API_VERSION}/containers/${TEST_CONTAINER}`;
const QUERY: LogsQuery = { tail: 200, follow: false };

describe('createDockerGameContainer', () => {
  const closers: Array<() => Promise<void>> = [];
  const captured = captureLogger();

  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all(closers.splice(0).map((close) => close()));
  });

  async function setup(handler: FakeDockerHandler) {
    const docker = await startFakeDocker(handler);
    closers.push(() => docker.close());
    return { docker, container: connect(docker.socketPath) };
  }

  function connect(socketPath: string): GameContainer {
    return createDockerGameContainer({
      socketPath,
      containerName: TEST_CONTAINER,
      logger: captured.logger,
    });
  }

  // Answers the routes the tests care about and fails loudly on any other request.
  function routes(table: Record<string, FakeDockerHandler>): FakeDockerHandler {
    return (req, res) => {
      const handler = table[`${req.method} ${req.url}`];
      if (!handler) {
        reply(res, 500, { message: `unexpected request ${req.method} ${req.url}` });
        return;
      }
      handler(req, res);
    };
  }

  async function failureOf(promise: Promise<unknown>): Promise<ContainerError> {
    const error = await promise.then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ContainerError);
    return error as ContainerError;
  }

  async function collect(source: AsyncIterable<LogLine>): Promise<LogLine[]> {
    const lines: LogLine[] = [];
    for await (const line of source) lines.push(line);
    return lines;
  }

  it('refuses a container name outside the pattern', () => {
    expect(() =>
      createDockerGameContainer({
        socketPath: '/unused',
        containerName: '../other',
        logger: captured.logger,
      }),
    ).toThrow('invalid container name');
  });

  describe('inspect', () => {
    it('sends GET /containers/{name}/json under the pinned API version', async () => {
      const { container, docker } = await setup(
        routes({ [`GET ${BASE}/json`]: (_req, res) => reply(res, 200, inspectResponse()) }),
      );

      await container.inspect();

      expect(docker.seen).toEqual([
        { method: 'GET', url: `/v1.44/containers/${TEST_CONTAINER}/json` },
      ]);
    });

    it('copies only the fields of the contract and never the environment', async () => {
      const { container } = await setup((_req, res) => reply(res, 200, inspectResponse()));

      const state = await container.inspect();

      expect(Object.keys(state).sort()).toEqual(
        [
          'exitCode',
          'finishedAt',
          'observedAt',
          'oomKilled',
          'restartCount',
          'running',
          'startedAt',
          'status',
        ].sort(),
      );
      expect(ContainerState.safeParse(state).success).toBe(true);
      expect(JSON.stringify(state)).not.toContain('teste');
      expect(captured.output()).not.toContain('teste');
      expect(captured.output()).not.toContain(SECRET_ENV_VALUE);
    });

    it('converts nanosecond timestamps and maps the zero time to null', async () => {
      const { container } = await setup((_req, res) => reply(res, 200, inspectResponse()));

      const state = await container.inspect();

      expect(state).toMatchObject({
        status: 'running',
        running: true,
        startedAt: '2026-01-01T10:00:00.123Z',
        finishedAt: null,
        exitCode: null,
        oomKilled: false,
        restartCount: 2,
      });
    });

    it('reports the exit code of a stopped container and a null start for one never started', async () => {
      const stopped = inspectResponse({
        State: {
          Status: 'exited',
          Running: false,
          ExitCode: 137,
          OOMKilled: true,
          FinishedAt: '2026-01-01T11:00:00.999999999Z',
        },
      });
      const created = inspectResponse({
        State: {
          Status: 'created',
          Running: false,
          StartedAt: '0001-01-01T00:00:00Z',
          FinishedAt: '0001-01-01T00:00:00Z',
        },
      });
      const responses = [stopped, created];
      const { container } = await setup((_req, res) => reply(res, 200, responses.shift()));

      expect(await container.inspect()).toMatchObject({
        status: 'exited',
        running: false,
        exitCode: 137,
        oomKilled: true,
        finishedAt: '2026-01-01T11:00:00.999Z',
      });
      expect(await container.inspect()).toMatchObject({
        status: 'created',
        startedAt: null,
        exitCode: null,
      });
    });

    it('answers DOCKER_ERROR to a response of an unexpected shape', async () => {
      const { container } = await setup((_req, res) => reply(res, 200, { State: { Status: 'x' } }));

      const error = await failureOf(container.inspect());

      expect(error.code).toBe('DOCKER_ERROR');
    });

    it('answers DOCKER_ERROR to a body that is not JSON', async () => {
      const { container } = await setup((_req, res) => res.writeHead(200).end('not json'));

      const error = await failureOf(container.inspect());

      expect(error.code).toBe('DOCKER_ERROR');
    });
  });

  describe('errors', () => {
    it('maps 404 to CONTAINER_NOT_FOUND', async () => {
      const { container } = await setup((_req, res) =>
        reply(res, 404, { message: 'No such container: someone-else' }),
      );

      const error = await failureOf(container.inspect());

      expect(error.code).toBe('CONTAINER_NOT_FOUND');
    });

    it('maps 500 to DOCKER_ERROR and keeps the Docker message out of the error', async () => {
      const dockerMessage = 'driver failed programming external connectivity SECRET-DETAIL';
      const { container } = await setup((_req, res) => reply(res, 500, { message: dockerMessage }));

      const error = await failureOf(container.start());

      expect(error.code).toBe('DOCKER_ERROR');
      expect(error.message).not.toContain('SECRET-DETAIL');
      expect(captured.output()).toContain('SECRET-DETAIL');
    });

    it('maps a missing socket to DOCKER_UNAVAILABLE', async () => {
      const container = connect(temporarySocketPath());

      const error = await failureOf(container.inspect());

      expect(error.code).toBe('DOCKER_UNAVAILABLE');
    });

    it('maps a server that never answers to DOCKER_TIMEOUT and destroys the request', async () => {
      let closed = false;
      const { container, docker } = await setup((req) => {
        req.socket.on('close', () => {
          closed = true;
        });
      });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

      const pending = failureOf(container.inspect());
      await vi.waitFor(() => expect(docker.seen).toHaveLength(1), { interval: 5 });
      await vi.advanceTimersByTimeAsync(10_000);
      const error = await pending;
      vi.useRealTimers();

      expect(error.code).toBe('DOCKER_TIMEOUT');
      await vi.waitFor(() => expect(closed).toBe(true));
    });
  });

  describe('start, stop and restart', () => {
    it.each([
      ['start', 'POST', `${BASE}/start`],
      ['stop', 'POST', `${BASE}/stop?t=120`],
      ['restart', 'POST', `${BASE}/restart?t=120`],
    ] as const)('%s sends exactly one %s %s', async (operation, method, url) => {
      const { container, docker } = await setup((_req, res) => reply(res, 204));

      const result = await container[operation]();

      expect(result).toEqual({ changed: true });
      expect(docker.seen).toEqual([{ method, url }]);
    });

    it.each(['start', 'stop', 'restart'] as const)(
      '%s turns 304 into changed: false',
      async (operation) => {
        const { container } = await setup((_req, res) => reply(res, 304));

        expect(await container[operation]()).toEqual({ changed: false });
      },
    );

    it('answers only after Docker answers, which is after the container stopped', async () => {
      let release: () => void = () => undefined;
      const { container, docker } = await setup((_req, res) => {
        release = () => reply(res, 204);
      });
      let settled = false;

      const pending = container.stop().finally(() => {
        settled = true;
      });
      await vi.waitFor(() => expect(docker.seen).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(settled).toBe(false);
      release();

      expect(await pending).toEqual({ changed: true });
    });

    it('passes other statuses on as DOCKER_ERROR', async () => {
      const { container } = await setup((_req, res) => reply(res, 409, { message: 'conflict' }));

      const error = await failureOf(container.start());

      expect(error.code).toBe('DOCKER_ERROR');
    });
  });

  describe('stats', () => {
    it('inspects first, then asks for one reading without one-shot', async () => {
      const { container, docker } = await setup(
        routes({
          [`GET ${BASE}/json`]: (_req, res) => reply(res, 200, inspectResponse()),
          [`GET ${BASE}/stats?stream=false`]: (_req, res) => reply(res, 200, statsResponse()),
        }),
      );

      const stats = await container.stats();

      expect(docker.seen.map((seen) => seen.url)).toEqual([
        `${BASE}/json`,
        `${BASE}/stats?stream=false`,
      ]);
      expect(stats).toMatchObject({
        cpuPercent: 40,
        onlineCpus: 4,
        memoryBytes: 800_000,
        memoryLimitBytes: 8_000_000,
        networkRxBytes: 100,
        networkTxBytes: 50,
      });
      expect(ContainerStats.safeParse(stats).success).toBe(true);
    });

    it('answers CONTAINER_NOT_RUNNING without calling stats when the container is stopped', async () => {
      const stopped = inspectResponse({ State: { Status: 'exited', Running: false } });
      const { container, docker } = await setup((_req, res) => reply(res, 200, stopped));

      const error = await failureOf(container.stats());

      expect(error.code).toBe('CONTAINER_NOT_RUNNING');
      expect(docker.seen).toHaveLength(1);
    });
  });

  describe('logs', () => {
    const NOW = '2026-01-01T10:00:00.5Z';

    function logsHandler(options: {
      tty: boolean;
      body: (res: import('node:http').ServerResponse) => void;
      docker?: { seen: string[] };
    }): FakeDockerHandler {
      return (req, res) => {
        options.docker?.seen.push(req.url ?? '');
        if (req.url === `${BASE}/json`) {
          reply(res, 200, inspectResponse({ Tty: options.tty }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/vnd.docker.raw-stream' });
        options.body(res);
      };
    }

    it('separates stdout and stderr of a container without a TTY', async () => {
      const { container } = await setup(
        logsHandler({
          tty: false,
          body: (res) => {
            const bytes = Buffer.concat([
              logFrame('stdout', `${NOW} started\n`),
              logFrame('stderr', `${NOW} warning\n`),
            ]);
            res.write(bytes.subarray(0, 5));
            setTimeout(() => res.end(bytes.subarray(5)), 10);
          },
        }),
      );

      const lines = await collect(container.logs(QUERY, new AbortController().signal));

      expect(lines).toEqual([
        { stream: 'stdout', at: '2026-01-01T10:00:00.500Z', text: 'started' },
        { stream: 'stderr', at: '2026-01-01T10:00:00.500Z', text: 'warning' },
      ]);
    });

    it('reads the raw stream of a container with a TTY as stdout', async () => {
      const { container } = await setup(
        logsHandler({ tty: true, body: (res) => res.end(`${NOW} tty line\r\n`) }),
      );

      const lines = await collect(container.logs(QUERY, new AbortController().signal));

      expect(lines).toEqual([
        { stream: 'stdout', at: '2026-01-01T10:00:00.500Z', text: 'tty line' },
      ]);
    });

    it('builds the query from the validated values only', async () => {
      const urls: string[] = [];
      const { container } = await setup(
        logsHandler({ tty: false, body: (res) => res.end(), docker: { seen: urls } }),
      );

      await collect(
        container.logs(
          { tail: 50, follow: false, since: '2026-01-01T10:00:00.250Z' },
          new AbortController().signal,
        ),
      );

      expect(urls).toEqual([
        `${BASE}/json`,
        `${BASE}/logs?stdout=1&stderr=1&timestamps=1&tail=50&follow=0&since=1767261600.25`,
      ]);
    });

    it('sends follow=1 and no since when asked to follow', async () => {
      const urls: string[] = [];
      const { container } = await setup(
        logsHandler({ tty: false, body: (res) => res.end(), docker: { seen: urls } }),
      );

      await collect(container.logs({ tail: 200, follow: true }, new AbortController().signal));

      expect(urls[1]).toBe(`${BASE}/logs?stdout=1&stderr=1&timestamps=1&tail=200&follow=1`);
    });

    it('closes the connection to Docker when a followed log is aborted', async () => {
      let dockerSideClosed = false;
      const { container } = await setup(
        logsHandler({
          tty: false,
          body: (res) => {
            res.on('close', () => {
              dockerSideClosed = true;
            });
            res.write(logFrame('stdout', `${NOW} one\n`));
          },
        }),
      );
      const abort = new AbortController();

      const lines: LogLine[] = [];
      for await (const line of container.logs({ tail: 200, follow: true }, abort.signal)) {
        lines.push(line);
        abort.abort();
      }

      expect(lines.map((line) => line.text)).toEqual(['one']);
      await vi.waitFor(() => expect(dockerSideClosed).toBe(true));
    });

    it('closes the connection when the consumer stops reading', async () => {
      let dockerSideClosed = false;
      const { container } = await setup(
        logsHandler({
          tty: false,
          body: (res) => {
            res.on('close', () => {
              dockerSideClosed = true;
            });
            res.write(logFrame('stdout', `${NOW} one\n`));
          },
        }),
      );

      for await (const line of container.logs(
        { tail: 200, follow: true },
        new AbortController().signal,
      )) {
        expect(line.text).toBe('one');
        break;
      }

      await vi.waitFor(() => expect(dockerSideClosed).toBe(true));
    });

    it('does not call Docker when the signal is already aborted', async () => {
      const { container, docker } = await setup((_req, res) => reply(res, 500));
      const abort = new AbortController();
      abort.abort();

      expect(await collect(container.logs(QUERY, abort.signal))).toEqual([]);
      expect(docker.seen).toHaveLength(0);
    });

    it('ends normally when Docker closes a followed stream', async () => {
      const { container } = await setup(
        logsHandler({
          tty: false,
          body: (res) => {
            res.write(
              logFrame(
                'stdout',
                `${NOW} last words
`,
              ),
            );
            setTimeout(() => res.end(), 10);
          },
        }),
      );

      const lines = await collect(
        container.logs({ tail: 200, follow: true }, new AbortController().signal),
      );

      expect(lines.map((line) => line.text)).toEqual(['last words']);
    });

    it('answers CONTAINER_NOT_FOUND on the first read when the container does not exist', async () => {
      const { container } = await setup((_req, res) => reply(res, 404, { message: 'no such' }));

      const error = await failureOf(collect(container.logs(QUERY, new AbortController().signal)));

      expect(error.code).toBe('CONTAINER_NOT_FOUND');
    });

    it('maps an error status of the logs request to DOCKER_ERROR', async () => {
      const { container } = await setup((req, res) => {
        if (req.url === `${BASE}/json`) reply(res, 200, inspectResponse());
        else reply(res, 500, { message: 'boom' });
      });

      const error = await failureOf(collect(container.logs(QUERY, new AbortController().signal)));

      expect(error.code).toBe('DOCKER_ERROR');
    });

    it('never writes the log text to the controller log', async () => {
      const { container } = await setup(
        logsHandler({
          tty: false,
          body: (res) => res.end(logFrame('stdout', `${NOW} LOG-TEXT-MARKER\n`)),
        }),
      );

      await collect(container.logs(QUERY, new AbortController().signal));

      expect(captured.output()).not.toContain('LOG-TEXT-MARKER');
    });
  });
});
