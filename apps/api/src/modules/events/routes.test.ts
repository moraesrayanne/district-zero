import http, { type ClientRequest, type IncomingMessage } from 'node:http';
import { type AddressInfo } from 'node:net';
import { HeartbeatEvent } from '@dz/shared/events';
import { ErrorResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createFakeClock, type FakeClock } from '../../platform/clock';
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
let port: number;
const open: Stream[] = [];

beforeEach(async () => {
  // Only the interval is faked: the sockets and vi.waitFor keep running on real timers.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  bus = new EventBus({ onListenerError: () => undefined });
  clock = createFakeClock();
  app = buildApp({ routes: [createEventsRoutes({ events: bus, clock })] });
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.server.address() as AddressInfo).port;
});

afterEach(async () => {
  for (const stream of open.splice(0)) stream.request.destroy();
  await app.close();
  vi.useRealTimers();
});

function connect(): Promise<Stream> {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: '127.0.0.1', port, path: '/api/events' }, (response) => {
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

    clock.advance(HEARTBEAT_INTERVAL_MS);
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);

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

    const response = await app.inject({ method: 'GET', url: '/api/events' });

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
