import http, { type ClientRequest, type IncomingMessage } from 'node:http';
import { type AddressInfo } from 'node:net';
import { HeartbeatEvent } from '@dz/shared/events';
import { ErrorResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { type FakeClock } from '../../platform/clock';
import { EventBus } from '../../platform/events';
import { createEventsRoutes, HEARTBEAT_INTERVAL_MS, MAX_STREAMS } from './routes';

interface Stream {
  request: ClientRequest;
  response: IncomingMessage;
  text(): string;
  closed: Promise<void>;
}

let app: ReturnType<typeof buildApp>;
let bus: EventBus;
let clock: FakeClock;
let fixture: SecurityFixture;
let cookie: string;
let port: number;
const open: Stream[] = [];

beforeEach(async () => {
  // Only the interval is faked: the sockets and vi.waitFor keep running on real timers.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  bus = new EventBus({ onListenerError: () => undefined });
  fixture = createSecurityFixture();
  clock = fixture.clock;
  cookie = await fixture.signIn(fixture.addUser('ana'));
  app = buildApp({
    routes: [createEventsRoutes({ events: bus, clock, sessions: fixture.sessions })],
    protection: fixture.protection,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.server.address() as AddressInfo).port;
});

afterEach(async () => {
  for (const stream of open.splice(0)) stream.request.destroy();
  await app.close();
  fixture.cleanup();
  vi.useRealTimers();
});

function connect(headers: Record<string, string> = { cookie }): Promise<Stream> {
  return new Promise((resolve, reject) => {
    const options = { host: '127.0.0.1', port, path: '/api/events', headers };
    const request = http.get(options, (response) => {
      let received = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => (received += chunk));
      const closed = new Promise<void>((done) => response.on('close', done));
      // The close of an aborted request is expected; nothing else reads this error.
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

const heartbeat = () => {
  clock.advance(HEARTBEAT_INTERVAL_MS);
  vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
};

describe('GET /api/events', () => {
  it('opens an event stream and announces the retry delay first', async () => {
    const stream = await connect();

    expect(stream.response.statusCode).toBe(200);
    expect(stream.response.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(stream.response.headers['cache-control']).toBe('no-cache, no-transform');
    expect(stream.response.headers['x-accel-buffering']).toBe('no');
    await received(stream, 'retry: 3000\n\n');
    expect(stream.text()).not.toContain('id:');
  });

  it('forwards a published event as `event` plus `data`', async () => {
    const stream = await connect();
    const event = { type: 'heartbeat', data: { at: '2026-01-01T12:00:00.000Z' } } as const;

    bus.publish(event);

    await received(stream, '\n\n' + 'event: heartbeat');
    expect(stream.text()).toContain(`event: heartbeat\ndata: ${JSON.stringify(event.data)}\n\n`);
  });

  it('sends a heartbeat with the clock time every 15 seconds', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');

    heartbeat();

    await received(stream, 'event: heartbeat');
    const data = /event: heartbeat\ndata: (.+)\n\n/.exec(stream.text())?.[1] ?? '';
    expect(
      HeartbeatEvent.parse({ type: 'heartbeat', data: JSON.parse(data) as unknown }).data.at,
    ).toBe('2026-01-01T12:00:15.000Z');
  });

  it('sends the same events to every connected client', async () => {
    const first = await connect();
    const second = await connect();

    bus.publish({ type: 'heartbeat', data: { at: '2026-01-01T12:00:00.000Z' } });

    await received(first, 'event: heartbeat');
    await received(second, 'event: heartbeat');
  });

  it('releases the subscription when the client closes the connection', async () => {
    const stream = await connect();
    await vi.waitFor(() => expect(bus.subscriberCount).toBe(1));

    stream.request.destroy();

    await vi.waitFor(() => expect(bus.subscriberCount).toBe(0));
  });

  it('answers 429 RATE_LIMITED to the connection after the limit', async () => {
    for (let index = 0; index < MAX_STREAMS; index++) await connect();

    const response = await app.inject({ method: 'GET', url: '/api/events', headers: { cookie } });

    expect(response.statusCode).toBe(429);
    expect(ErrorResponse.parse(response.json()).code).toBe('RATE_LIMITED');
    expect(bus.subscriberCount).toBe(MAX_STREAMS);
  });

  it('accepts a new connection once one of the others leaves', async () => {
    const streams: Stream[] = [];
    for (let index = 0; index < MAX_STREAMS; index++) streams.push(await connect());

    streams[0]!.request.destroy();
    await vi.waitFor(() => expect(bus.subscriberCount).toBe(MAX_STREAMS - 1));

    const stream = await connect();
    expect(stream.response.statusCode).toBe(200);
  });

  it('keeps serving a client when another subscriber of the bus throws', async () => {
    bus.subscribe(() => {
      throw new Error('boom');
    });
    const stream = await connect();

    bus.publish({ type: 'heartbeat', data: { at: '2026-01-01T12:00:00.000Z' } });

    await received(stream, 'event: heartbeat');
  });

  it('ends the open connections and stops the timer when the app closes', async () => {
    const stream = await connect();
    const clearInterval = vi.spyOn(globalThis, 'clearInterval');

    await app.close();

    await stream.closed;
    expect(stream.response.complete).toBe(true);
    expect(clearInterval).toHaveBeenCalled();
    expect(bus.subscriberCount).toBe(0);
  });
});

describe('GET /api/events and the session', () => {
  const rejected = (headers?: Record<string, string>) => connect(headers ?? {});

  it('refuses a connection without a session', async () => {
    const stream = await rejected();
    await stream.closed;

    expect(stream.response.statusCode).toBe(401);
    expect(ErrorResponse.parse(JSON.parse(stream.text() || '{}')).code).toBe('UNAUTHORIZED');
    expect(bus.subscriberCount).toBe(0);
  });

  it('refuses a session that is not active yet, and an expired one', async () => {
    const waiting = await fixture.signIn(fixture.addUser('bia'), 'totp_required');
    const first = await fixture.signIn(fixture.addUser('caio'), 'first_access');

    expect((await rejected({ cookie: waiting })).response.statusCode).toBe(401);
    expect((await rejected({ cookie: first })).response.statusCode).toBe(403);

    clock.advance(31 * 24 * 60 * 60 * 1000);
    expect((await rejected({ cookie })).response.statusCode).toBe(401);
  });

  it('closes the stream at the next heartbeat after the session ends', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');

    await fixture.sessions.revoke(1, 'logout');
    expect(stream.response.destroyed).toBe(false);
    heartbeat();

    await stream.closed;
    expect(stream.response.complete).toBe(true);
    await vi.waitFor(() => expect(bus.subscriberCount).toBe(0));
  });

  it('closes the stream when another process ends the session behind the API', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');

    // What the CLI does: a write to the database, with nothing going through this app.
    fixture.database.client
      .prepare('UPDATE sessions SET revoked_at = 1, revoked_reason = ?')
      .run('reset');
    heartbeat();

    await stream.closed;
  });

  it('closes only the streams of the session that ended', async () => {
    const other = await fixture.signIn(fixture.addUser('bia'));
    const mine = await connect();
    const theirs = await connect({ cookie: other });
    await received(mine, 'retry: 3000');
    await received(theirs, 'retry: 3000');

    await fixture.sessions.revoke(2, 'logout');
    heartbeat();

    await theirs.closed;
    expect(mine.response.destroyed).toBe(false);
    heartbeat();
    await received(mine, 'event: heartbeat');
  });

  it('closes the stream when the active session runs out of its 30 days', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');

    clock.advance(30 * 24 * 60 * 60 * 1000);
    heartbeat();

    await stream.closed;
  });

  it('does not count an open stream as use of the session', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');
    const lastUsed = () =>
      fixture.database.client.prepare('SELECT last_used_at AS at FROM sessions').get()?.at;
    const before = lastUsed();

    clock.advance(10 * 60 * 1000);
    heartbeat();
    await received(stream, 'event: heartbeat');

    expect(lastUsed()).toBe(before);
  });

  it('keeps the streams open when the check fails', async () => {
    const stream = await connect();
    await received(stream, 'retry: 3000');
    vi.spyOn(fixture.sessions, 'filterValid').mockRejectedValue(new Error('banco ocupado'));

    heartbeat();
    await received(stream, 'event: heartbeat');

    expect(stream.response.destroyed).toBe(false);
  });
});
