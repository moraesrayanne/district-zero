import http, { type ClientRequest, type IncomingMessage } from 'node:http';
import { type AddressInfo } from 'node:net';
import { ErrorResponse, SERVER_LOG_STREAMS_MAX, ServerLogLine, ServerLogStatus } from '@dz/shared';
import { type ContainerState, type LogLine, type LogsQuery } from '@dz/shared/controller';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { AppError } from '../../core/errors/app-error';
import { createFakeClock } from '../../platform/clock';
import { ControllerSimulator } from '../../platform/controller-client/simulator';
import { createServerLogRoutes } from './log-routes';
import { createCapturedLogger } from '../../platform/logger';
import { SSE_HEARTBEAT_INTERVAL_MS } from '../../platform/events/sse';
import { type ControllerPort } from './ports';

// A log the test feeds by hand: it counts the iterators that are open, like the slots of the
// controller.
class FakeController implements Pick<ControllerPort, 'getState' | 'logs'> {
  lines: LogLine[] = [];
  open = 0;
  queries: LogsQuery[] = [];
  running = true;
  unavailable = false;
  private ended = false;
  private failure = false;
  private wakers: (() => void)[] = [];

  getState(): Promise<ContainerState> {
    if (this.unavailable) {
      return Promise.reject(
        new AppError('CONTROLLER_UNAVAILABLE', 'The controller is unavailable'),
      );
    }
    return Promise.resolve({
      status: this.running ? 'running' : 'exited',
      running: this.running,
      startedAt: null,
      finishedAt: null,
      exitCode: 0,
      oomKilled: false,
      restartCount: 0,
      observedAt: '2026-01-01T12:00:00.000Z',
    });
  }

  push(text: string, stream: LogLine['stream'] = 'stdout') {
    this.lines.push({ stream, at: '2026-01-01T12:00:00.000Z', text });
    this.wake();
  }

  end() {
    this.ended = true;
    this.wake();
  }

  fail() {
    this.failure = true;
    this.wake();
  }

  private wake() {
    for (const waker of this.wakers.splice(0)) waker();
  }

  logs(query: LogsQuery): AsyncIterable<LogLine> {
    this.queries.push(query);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const feed = this;
    return {
      [Symbol.asyncIterator]() {
        feed.open += 1;
        let index = 0;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          feed.open -= 1;
        };
        return {
          async next(): Promise<IteratorResult<LogLine>> {
            for (;;) {
              if (done) return { done: true, value: undefined };
              if (feed.failure) {
                finish();
                throw new AppError('CONTROLLER_UNAVAILABLE', 'The controller is unavailable');
              }
              const line = feed.lines[index];
              if (line !== undefined) {
                index += 1;
                return { done: false, value: line };
              }
              if (feed.ended) {
                finish();
                return { done: true, value: undefined };
              }
              await new Promise<void>((resolve) => feed.wakers.push(resolve));
            }
          },
          return(): Promise<IteratorResult<LogLine>> {
            finish();
            feed.wake();
            return Promise.resolve({ done: true, value: undefined });
          },
        };
      },
    };
  }
}

interface Stream {
  request: ClientRequest;
  response: IncomingMessage;
  text(): string;
  closed: Promise<void>;
}

let app: ReturnType<typeof buildApp>;
let fixture: SecurityFixture;
let controller: FakeController;
let captured: ReturnType<typeof createCapturedLogger>;
let cookie: string;
let port: number;
let appClosed: boolean;
const open: Stream[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  appClosed = false;
  controller = new FakeController();
  captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  fixture = createSecurityFixture();
  cookie = await fixture.signIn(fixture.addUser('ana'));
  app = buildApp({
    logger: captured.logger,
    routes: [createServerLogRoutes({ controller, sessions: fixture.sessions })],
    protection: fixture.protection,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.server.address() as AddressInfo).port;
});

afterEach(async () => {
  for (const stream of open.splice(0)) stream.request.destroy();
  if (!appClosed) await app.close();
  fixture.cleanup();
  vi.useRealTimers();
});

function connect(query = '', headers: Record<string, string> = { cookie }): Promise<Stream> {
  return new Promise((resolve, reject) => {
    const options = { host: '127.0.0.1', port, path: `/api/server/log${query}`, headers };
    const request = http.get(options, (response) => {
      let received = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => (received += chunk));
      const closed = new Promise<void>((done) => response.on('close', done));
      request.on('error', () => undefined);
      const stream = { request, response, text: () => received, closed };
      open.push(stream);
      resolve(stream);
    });
    request.on('error', reject);
  });
}

const received = (stream: Stream, fragment: string) =>
  vi.waitFor(() => expect(stream.text()).toContain(fragment));

// The events of a stream, in order, as the browser would parse them.
function eventsOf(stream: Stream) {
  return stream
    .text()
    .split('\n\n')
    .map((block) => /^event: (\w+)\ndata: (.+)$/m.exec(block))
    .filter((match) => match !== null)
    .map((match) => ({ event: match[1], data: JSON.parse(match[2] ?? '') as unknown }));
}

const lineEvents = (stream: Stream) =>
  eventsOf(stream)
    .filter(({ event }) => event === 'line')
    .map(({ data }) => ServerLogLine.parse(data));

const heartbeat = () => {
  fixture.clock.advance(SSE_HEARTBEAT_INTERVAL_MS);
  vi.advanceTimersByTime(SSE_HEARTBEAT_INTERVAL_MS);
};

describe('GET /api/server/log', () => {
  it('needs a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/server/log' });

    expect(response.statusCode).toBe(401);
    expect(controller.queries).toEqual([]);
  });

  it('opens a stream of events with the last lines first, in order', async () => {
    controller.push('[05-12-26 18:43:28.999] LOG  : General      f:0 st:1> started');
    controller.push('[05-12-26 18:43:29.100] WARN : Script       f:0 st:2 at X > careful');
    controller.push('[05-12-26 18:43:29.200] ERROR: General      f:0 st:3 at X > broke');
    controller.push('Exception in thread main', 'stderr');

    const stream = await connect();
    await vi.waitFor(() => expect(lineEvents(stream)).toHaveLength(4));

    expect(stream.response.statusCode).toBe(200);
    expect(stream.response.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(stream.response.headers['x-accel-buffering']).toBe('no');
    expect(stream.text()).not.toContain('id:');
    const lines = lineEvents(stream);
    expect(lines.map(({ id }) => id)).toEqual([1, 2, 3, 4]);
    expect(lines.map(({ level }) => level)).toEqual(['info', 'warn', 'error', 'warn']);
    expect(lines[3]).toMatchObject({ stream: 'stderr', text: 'Exception in thread main' });
    expect(eventsOf(stream)[0]).toMatchObject({ event: 'status', data: { serverRunning: true } });
  });

  it('asks the controller for 500 lines and to follow, unless the screen asks for less', async () => {
    await connect();
    await connect('?tail=20');

    expect(controller.queries).toEqual([
      { tail: 500, follow: true },
      { tail: 20, follow: true },
    ]);
  });

  it.each(['?tail=0', '?tail=1001', '?tail=abc', '?since=2026-01-01T00:00:00Z'])(
    'refuses the query %s without asking the controller',
    async (query) => {
      const stream = await connect(query);
      await stream.closed;

      expect(stream.response.statusCode).toBe(400);
      expect(controller.queries).toEqual([]);
    },
  );

  it('delivers the new lines as they come, with the next id', async () => {
    controller.push('first');
    const stream = await connect();
    await vi.waitFor(() => expect(lineEvents(stream)).toHaveLength(1));

    controller.push('second');

    await vi.waitFor(() => expect(lineEvents(stream).map(({ id }) => id)).toEqual([1, 2]));
  });

  it('hides IPs, Steam identifiers and cuts a very long line', async () => {
    controller.push(
      'LOG  : Network f:0 st:1> connection from 203.0.113.9:16261 steam 76561190000000001',
    );
    controller.push(`LOG  : General f:0 st:2> ${'x'.repeat(5000)}`);

    const stream = await connect();
    await vi.waitFor(() => expect(lineEvents(stream)).toHaveLength(2));

    const [first, second] = lineEvents(stream);
    expect(first?.text).not.toMatch(/203\.0\.113\.9|76561190000000001/);
    expect(first?.text).toContain('[oculto]');
    expect(second?.text.length).toBeLessThanOrEqual(2000);
  });

  it('sends a comment as heartbeat every 15 seconds', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');

    heartbeat();

    await received(stream, ': heartbeat\n\n');
  });

  it('refuses the stream after the limit with LOG_STREAMS_LIMIT, and accepts one when another leaves', async () => {
    const streams: Stream[] = [];
    for (let index = 0; index < SERVER_LOG_STREAMS_MAX; index += 1) streams.push(await connect());

    const refused = await app.inject({
      method: 'GET',
      url: '/api/server/log',
      headers: { cookie },
    });

    expect(refused.statusCode).toBe(429);
    expect(ErrorResponse.parse(refused.json()).code).toBe('LOG_STREAMS_LIMIT');
    expect(controller.open).toBe(SERVER_LOG_STREAMS_MAX);

    streams[0]?.request.destroy();
    await vi.waitFor(() => expect(controller.open).toBe(SERVER_LOG_STREAMS_MAX - 1));
    expect((await connect()).response.statusCode).toBe(200);
  });

  it('gives the iterator of the controller back when the client closes the connection', async () => {
    const stream = await connect();
    await vi.waitFor(() => expect(controller.open).toBe(1));

    stream.request.destroy();

    await vi.waitFor(() => expect(controller.open).toBe(0));
  });

  it('closes the stream and gives the iterator back when the app closes', async () => {
    const stream = await connect();
    await vi.waitFor(() => expect(controller.open).toBe(1));

    appClosed = true;
    await app.close();

    await stream.closed;
    expect(stream.response.complete).toBe(true);
    expect(controller.open).toBe(0);
  });

  it('closes the stream at the next heartbeat after the session ends', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');

    await fixture.sessions.revoke(1, 'logout');
    heartbeat();

    await stream.closed;
    await vi.waitFor(() => expect(controller.open).toBe(0));
  });

  it('sends the last lines and then `serverRunning: false` when the server is off', async () => {
    controller.running = false;
    controller.push('last line of the old run');
    controller.end();

    const stream = await connect();
    await stream.closed;

    const events = eventsOf(stream);
    expect(events.map(({ event }) => event)).toEqual(['line', 'status']);
    expect(ServerLogStatus.parse(events[1]?.data)).toEqual({ serverRunning: false });
    expect(controller.open).toBe(0);
  });

  it('says the server went off when the controller ends the stream', async () => {
    controller.push('before');
    const stream = await connect();
    await vi.waitFor(() => expect(lineEvents(stream)).toHaveLength(1));

    controller.end();

    await stream.closed;
    expect(eventsOf(stream).map(({ event }) => event)).toEqual(['status', 'line', 'status']);
    expect(eventsOf(stream).at(-1)?.data).toEqual({ serverRunning: false });
  });

  it('answers 503 CONTROLLER_UNAVAILABLE without opening a stream, and keeps no slot', async () => {
    controller.unavailable = true;
    for (let index = 0; index < SERVER_LOG_STREAMS_MAX + 1; index += 1) {
      const refused = await app.inject({
        method: 'GET',
        url: '/api/server/log',
        headers: { cookie },
      });
      expect(refused.statusCode).toBe(503);
      expect(ErrorResponse.parse(refused.json()).code).toBe('CONTROLLER_UNAVAILABLE');
    }
    expect(controller.queries).toEqual([]);

    controller.unavailable = false;
    expect((await connect()).response.statusCode).toBe(200);
  });

  it('closes without a `status` when the controller fails in the middle', async () => {
    const stream = await connect();
    await vi.waitFor(() => expect(controller.open).toBe(1));

    controller.fail();

    await stream.closed;
    expect(eventsOf(stream).map(({ event }) => event)).toEqual(['status']);
    expect(controller.open).toBe(0);
  });

  it('never writes the text of a line in the log of the API', async () => {
    controller.push('LOG  : Network f:0 st:1> a secret-looking sentence from 203.0.113.9');
    const stream = await connect();
    await vi.waitFor(() => expect(lineEvents(stream)).toHaveLength(1));
    stream.request.destroy();
    await vi.waitFor(() => expect(controller.open).toBe(0));
    controller.fail();

    expect(captured.text()).not.toContain('secret-looking');
    expect(captured.text()).not.toContain('203.0.113.9');
  });
});

describe('with the simulator of the controller', () => {
  it('delivers the last lines of the old run and ends when the server is off', async () => {
    const clock = createFakeClock();
    const simulator = new ControllerSimulator({
      clock,
      sleep: (milliseconds) => {
        clock.advance(milliseconds);
        return Promise.resolve();
      },
    });
    await simulator.start();
    clock.advance(10 * 60 * 1000);
    await simulator.stop();
    const local = buildApp({
      routes: [createServerLogRoutes({ controller: simulator, sessions: fixture.sessions })],
      protection: fixture.protection,
    });
    await local.ready();

    const response = await local.inject({
      method: 'GET',
      url: '/api/server/log?tail=5',
      headers: { cookie },
    });
    await local.close();

    expect(response.statusCode).toBe(200);
    expect(response.body.match(/event: line/g)).toHaveLength(5);
    expect(response.body.endsWith('event: status\ndata: {"serverRunning":false}\n\n')).toBe(true);
  });
});
