import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeEventSource } from '@/test/fake-event-source';
import { makeErrorResponse } from '@/test/msw/factories';

import {
  createLogStream,
  OFF_RETRY_MS,
  RECONNECT_DELAYS_MS,
  SILENCE_TIMEOUT_MS,
  type LogStream,
} from './stream';

const LINE = JSON.stringify({
  id: 1,
  at: '2026-12-10T23:14:01.000Z',
  stream: 'stdout',
  level: 'info',
  text: 'hello',
});

const streams: LogStream[] = [];

function start(fetchImpl: typeof fetch = () => Promise.reject(new Error('offline'))) {
  const handlers = {
    onOpen: vi.fn(),
    onLine: vi.fn(),
    onRunning: vi.fn(),
    onConnection: vi.fn(),
  };
  const stream = createLogStream(handlers, { EventSourceImpl: FakeEventSource, fetchImpl });
  streams.push(stream);
  return { handlers, stream };
}

// A plain object: the body stream of a real Response does not go well with fake timers.
const answer = (status: number, body: unknown = {}) =>
  vi.fn(() =>
    Promise.resolve({ status, json: () => Promise.resolve(body) } as unknown as Response),
  );

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.reset();
});

afterEach(() => {
  for (const stream of streams.splice(0)) stream.close();
  vi.useRealTimers();
});

describe('createLogStream', () => {
  it('opens one connection and tells when it is online', () => {
    const { handlers } = start();
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.latest.url).toBe('/api/server/log?tail=500');
    expect(handlers.onConnection).toHaveBeenLastCalledWith('connecting');

    FakeEventSource.latest.open();

    expect(handlers.onConnection).toHaveBeenLastCalledWith('online');
    expect(handlers.onOpen).toHaveBeenCalledTimes(1);
  });

  it('delivers the lines and the state of the server, and ignores what is not the contract', () => {
    const { handlers } = start();
    const source = FakeEventSource.latest;
    source.open();

    source.emit('line', LINE);
    source.emit('line', 'not json');
    source.emit('line', JSON.stringify({ id: 2, text: 'no level' }));
    source.emit('status', JSON.stringify({ serverRunning: true }));

    expect(handlers.onLine).toHaveBeenCalledTimes(1);
    expect(handlers.onLine).toHaveBeenCalledWith(expect.objectContaining({ id: 1, text: 'hello' }));
    expect(handlers.onRunning).toHaveBeenCalledWith(true);
  });

  it('closes the connection when the server is off, and looks again later', () => {
    const { handlers } = start();
    const first = FakeEventSource.latest;
    first.open();

    first.emit('status', JSON.stringify({ serverRunning: false }));

    expect(handlers.onRunning).toHaveBeenCalledWith(false);
    expect(first.readyState).toBe(2);
    expect(FakeEventSource.instances).toHaveLength(1);

    vi.advanceTimersByTime(OFF_RETRY_MS);

    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('says "reconnecting" and lets the browser retry while it is connecting', () => {
    const { handlers } = start();
    FakeEventSource.latest.open();

    FakeEventSource.latest.fail();

    expect(handlers.onConnection).toHaveBeenLastCalledWith('reconnecting');
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('reconnects after the silence of three heartbeats', () => {
    const { handlers } = start();
    FakeEventSource.latest.open();

    vi.advanceTimersByTime(SILENCE_TIMEOUT_MS);

    expect(handlers.onConnection).toHaveBeenLastCalledWith('reconnecting');
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.instances[0]?.readyState).toBe(2);
  });

  it('a line keeps the connection alive', () => {
    start();
    FakeEventSource.latest.open();

    vi.advanceTimersByTime(SILENCE_TIMEOUT_MS - 1000);
    FakeEventSource.latest.emit('line', LINE);
    vi.advanceTimersByTime(SILENCE_TIMEOUT_MS - 1000);

    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('stops for good on a refusal for too many streams, without retrying', async () => {
    const fetchImpl = answer(429, makeErrorResponse({ code: 'LOG_STREAMS_LIMIT' }));
    const { handlers } = start(fetchImpl);

    FakeEventSource.latest.fail({ closed: true });
    await vi.advanceTimersByTimeAsync(60_000);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(handlers.onConnection).toHaveBeenLastCalledWith('limit');
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('retries with growing delays after any other refusal', async () => {
    const { handlers } = start(answer(503, makeErrorResponse({ code: 'CONTROLLER_UNAVAILABLE' })));

    FakeEventSource.latest.fail({ closed: true });
    await vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[0]);
    expect(FakeEventSource.instances).toHaveLength(2);

    FakeEventSource.latest.fail({ closed: true });
    await vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[1] - 1);
    expect(FakeEventSource.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeEventSource.instances).toHaveLength(3);
    expect(handlers.onConnection).toHaveBeenLastCalledWith('reconnecting');
  });

  it('opens again at once when asked, after a refusal', async () => {
    const { stream } = start(answer(429, makeErrorResponse({ code: 'LOG_STREAMS_LIMIT' })));
    FakeEventSource.latest.fail({ closed: true });
    await vi.advanceTimersByTimeAsync(10);

    stream.reconnect();

    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('closes the connection and every timer', async () => {
    const { stream } = start();
    FakeEventSource.latest.open();

    stream.close();
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(FakeEventSource.latest.readyState).toBe(2);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
