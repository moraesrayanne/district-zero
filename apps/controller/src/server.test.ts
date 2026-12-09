import type { AddressInfo } from 'node:net';

import { CONTROLLER_ROUTES, ControllerError, type LogsQuery } from '@dz/shared/controller';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ContainerError } from './game-container';
import { createControllerServer, type ControllerServer } from './server';
import { captureLogger } from './test-support/capture-logger';
import { LOG_MARKER, TEST_SECRET } from './test-support/constants';
import { createFakeContainer, STATE, STATS } from './test-support/fake-container';
import { emptyLines, followUntilAborted, logLine } from './test-support/log-helpers';
import { open, send, type RawOptions } from './test-support/http-client';

const AUTH = { authorization: `Bearer ${TEST_SECRET}` };

describe('controller http server', () => {
  let container = createFakeContainer();
  let captured = captureLogger();
  let controller: ControllerServer;
  let port = 0;

  async function start(fake = createFakeContainer()) {
    container = fake;
    captured = captureLogger();
    controller = createControllerServer({
      container: fake,
      secret: TEST_SECRET,
      logger: captured.logger,
    });
    await new Promise<void>((resolve) => controller.server.listen(0, '127.0.0.1', resolve));
    port = (controller.server.address() as AddressInfo).port;
  }

  function authed(path: string, options: RawOptions = {}) {
    return send(port, path, { ...options, headers: { ...AUTH, ...options.headers } });
  }

  beforeEach(() => start());

  afterEach(async () => {
    await controller.close();
    const output = captured.output();
    expect(output).not.toContain(TEST_SECRET);
    expect(output).not.toContain(LOG_MARKER);
    expect(output.toLowerCase()).not.toContain('authorization');
  });

  describe('authentication', () => {
    it('answers GET /health without the secret', async () => {
      const response = await send(port, '/health');

      expect(response.status).toBe(200);
      expect(response.json()).toEqual({ status: 'ok' });
    });

    it('answers 401 in the contract format with no secret', async () => {
      const response = await send(port, '/state');

      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
      expect(ControllerError.parse(response.json()).code).toBe('UNAUTHORIZED');
      expect(container.inspect).not.toHaveBeenCalled();
    });

    it('answers 401 with a wrong secret', async () => {
      const response = await send(port, '/state', {
        headers: { authorization: 'Bearer wrong-secret-wrong-secret-wrong-secret' },
      });

      expect(response.status).toBe(401);
      expect(ControllerError.parse(response.json()).code).toBe('UNAUTHORIZED');
    });

    it('answers the same 401 whatever is wrong with the header', async () => {
      const bodies = new Set<string>();
      for (const authorization of [
        undefined,
        `Basic ${TEST_SECRET}`,
        'Bearer ',
        `Bearer  ${TEST_SECRET}`,
        'Bearer nope',
      ]) {
        const response = await send(port, '/state', {
          headers: authorization === undefined ? {} : { authorization },
        });
        expect(response.status).toBe(401);
        bodies.add(response.text);
      }

      expect(bodies.size).toBe(1);
    });

    it('answers 401, not 404, for an unknown route without the secret', async () => {
      const response = await send(port, '/nothing-here');

      expect(response.status).toBe(401);
    });

    it('answers 404 for an unknown route with the secret', async () => {
      const response = await authed('/nothing-here');

      expect(response.status).toBe(404);
      expect(ControllerError.parse(response.json()).code).toBe('NOT_FOUND');
    });
  });

  describe('routes', () => {
    it('GET /state returns the validated state', async () => {
      const response = await authed(CONTROLLER_ROUTES.state.path);

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
      expect(response.json()).toEqual(STATE);
      expect(container.inspect).toHaveBeenCalledOnce();
    });

    it('GET /stats returns the validated stats', async () => {
      const response = await authed(CONTROLLER_ROUTES.stats.path);

      expect(response.json()).toEqual(STATS);
      expect(container.stats).toHaveBeenCalledOnce();
    });

    it.each([
      ['start', { changed: true }],
      ['stop', { changed: true }],
      ['restart', { changed: false }],
    ] as const)('POST /%s calls only that method', async (name, expected) => {
      const response = await authed(CONTROLLER_ROUTES[name].path, { method: 'POST' });

      expect(response.status).toBe(200);
      expect(response.json()).toEqual(expected);
      const called = (['start', 'stop', 'restart'] as const).filter(
        (method) => container[method].mock.calls.length > 0,
      );
      expect(called).toEqual([name]);
    });

    it('turns a ContainerError into the status and code of the contract', async () => {
      container.inspect.mockRejectedValueOnce(new ContainerError('CONTAINER_NOT_FOUND'));

      const response = await authed('/state');

      expect(response.status).toBe(404);
      expect(ControllerError.parse(response.json()).code).toBe('CONTAINER_NOT_FOUND');
    });

    it.each([
      ['CONTAINER_NOT_RUNNING', 409],
      ['DOCKER_UNAVAILABLE', 503],
      ['DOCKER_TIMEOUT', 504],
    ] as const)('maps %s to %i', async (code, status) => {
      container.stop.mockRejectedValueOnce(new ContainerError(code));

      const response = await authed('/stop', { method: 'POST' });

      expect(response.status).toBe(status);
      expect(ControllerError.parse(response.json()).code).toBe(code);
    });

    it('turns any other error into a generic 500 and logs it', async () => {
      container.stats.mockRejectedValueOnce(new Error('boom with internal detail'));

      const response = await authed('/stats');

      expect(response.status).toBe(500);
      expect(ControllerError.parse(response.json())).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'internal error',
      });
      expect(response.text).not.toContain('boom');
      expect(captured.output()).toContain('boom with internal detail');
    });

    it('answers a generic 500 when the container returns an extra field', async () => {
      container.inspect.mockResolvedValueOnce({ ...STATE, env: ['PASSWORD=hunter2'] } as never);

      const response = await authed('/state');

      expect(response.status).toBe(500);
      expect(response.text).not.toContain('hunter2');
      expect(ControllerError.parse(response.json()).code).toBe('INTERNAL_ERROR');
      expect(captured.output()).not.toContain('hunter2');
    });
  });

  describe('request shape', () => {
    it.each([
      ['GET', '/state/../start'],
      ['POST', '/state/../start'],
      ['POST', '/%73tart'],
      ['GET', '//state'],
      ['GET', '/STATE'],
      ['GET', '/state/'],
      ['GET', '/start'],
      ['POST', '/state'],
      ['PUT', '/stop'],
    ])('answers 404 for %s %s and calls nothing', async (method, path) => {
      const response = await authed(path, { method });

      expect(response.status).toBe(404);
      for (const fn of [
        container.inspect,
        container.stats,
        container.start,
        container.stop,
        container.restart,
        container.logs,
      ]) {
        expect(fn).not.toHaveBeenCalled();
      }
    });

    it('answers 400 for a query string on a route that takes none', async () => {
      const response = await authed('/state?x=1');

      expect(response.status).toBe(400);
      expect(ControllerError.parse(response.json()).code).toBe('VALIDATION_ERROR');
      expect(container.inspect).not.toHaveBeenCalled();
    });

    it('accepts an empty query string', async () => {
      const response = await authed('/state?');

      expect(response.status).toBe(200);
    });

    it('answers 400 for a POST with a body', async () => {
      const response = await authed('/stop', {
        method: 'POST',
        body: '{"force":true}',
        headers: { 'content-type': 'application/json' },
      });

      expect(response.status).toBe(400);
      expect(ControllerError.parse(response.json()).code).toBe('VALIDATION_ERROR');
      expect(container.stop).not.toHaveBeenCalled();
    });

    it('answers 400 for a chunked POST', async () => {
      const response = await authed('/stop', {
        method: 'POST',
        headers: { 'transfer-encoding': 'chunked' },
        body: '',
      });

      expect(response.status).toBe(400);
      expect(container.stop).not.toHaveBeenCalled();
    });

    it('answers 401 before it looks at a body', async () => {
      const response = await send(port, '/stop', { method: 'POST', body: 'x' });

      expect(response.status).toBe(401);
    });

    it.each([
      '/logs?tail=0',
      '/logs?tail=5001',
      '/logs?tail=abc',
      '/logs?follow=maybe',
      '/logs?since=yesterday',
      '/logs?extra=1',
    ])('answers 400 for %s', async (path) => {
      const response = await authed(path);

      expect(response.status).toBe(400);
      expect(ControllerError.parse(response.json()).code).toBe('VALIDATION_ERROR');
      expect(container.logs).not.toHaveBeenCalled();
    });
  });

  describe('GET /logs', () => {
    it('delivers the lines as NDJSON', async () => {
      container.logs.mockImplementation(async function* () {
        await Promise.resolve();
        yield logLine(`first ${LOG_MARKER}`);
        yield logLine('second');
      });

      const response = await authed('/logs');

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toBe('application/x-ndjson');
      const lines = response.text.trimEnd().split('\n');
      expect(lines.map((line) => (JSON.parse(line) as { text: string }).text)).toEqual([
        `first ${LOG_MARKER}`,
        'second',
      ]);
    });

    it('passes the parsed query to the container', async () => {
      await authed('/logs?tail=50&follow=true&since=2026-01-01T00:00:00.000Z');

      const query = container.logs.mock.calls[0]?.[0] as LogsQuery;
      expect(query).toEqual({ tail: 50, follow: true, since: '2026-01-01T00:00:00.000Z' });
    });

    it('answers an empty 200 when the container has no lines', async () => {
      container.logs.mockImplementation(emptyLines);

      const response = await authed('/logs');

      expect(response.status).toBe(200);
      expect(response.text).toBe('');
    });

    it('turns an error raised while the stream opens into the contract status', async () => {
      // eslint-disable-next-line require-yield
      container.logs.mockImplementation(async function* () {
        await Promise.resolve();
        throw new ContainerError('CONTAINER_NOT_FOUND');
      });

      const response = await authed('/logs?follow=true');

      expect(response.status).toBe(404);
      expect(ControllerError.parse(response.json()).code).toBe('CONTAINER_NOT_FOUND');
    });

    it('turns a synchronous error from logs() into the contract status', async () => {
      container.logs.mockImplementation(() => {
        throw new ContainerError('DOCKER_UNAVAILABLE');
      });

      const response = await authed('/logs');

      expect(response.status).toBe(503);
    });

    it('answers 500 when the first line breaks the contract', async () => {
      container.logs.mockImplementation(async function* () {
        await Promise.resolve();
        yield { stream: 'stdout', at: 'not a date', text: LOG_MARKER } as never;
      });

      const response = await authed('/logs');

      expect(response.status).toBe(500);
      expect(response.text).not.toContain(LOG_MARKER);
    });

    it('aborts the signal when the client closes the connection', async () => {
      let received: AbortSignal | undefined;
      container.logs.mockImplementation((_query, signal) => {
        received = signal;
        return followUntilAborted(signal, 'hello');
      });

      const response = await open(port, '/logs?follow=true', { headers: AUTH });
      await new Promise((resolve) => response.once('data', resolve));
      expect(received?.aborted).toBe(false);
      response.destroy();

      await vi.waitFor(() => expect(received?.aborted).toBe(true));
    });

    it('stops reading the game log while the client does not read, so the burst stays out of memory', async () => {
      let pulled = 0;
      container.logs.mockImplementation(async function* (_query, signal) {
        const text = 'x'.repeat(16_000);
        while (!signal.aborted) {
          pulled += 1;
          yield logLine(text);
          await new Promise((resolve) => setImmediate(resolve));
        }
      });

      const response = await open(port, '/logs?follow=true', { headers: AUTH });
      try {
        response.pause();
        // The buffers of the socket fill at a speed that depends on the machine, so wait until the
        // count stops moving instead of sampling it at fixed times. Without backpressure it never does.
        let steady = 0;
        let last = -1;
        for (let polls = 0; polls < 100 && steady < 5; polls += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          steady = pulled === last ? steady + 1 : 0;
          last = pulled;
        }

        expect(steady).toBe(5);
        // Loopback buffers hold a few MB at most: 16 KB lines mean a few hundred, never the thousands
        // a game dumps while it starts.
        expect(pulled).toBeLessThan(3000);
      } finally {
        response.destroy();
      }
    }, 20_000);

    it('refuses the fifth simultaneous stream with 429 and accepts a new one after a close', async () => {
      container.logs.mockImplementation((_query, signal) => followUntilAborted(signal, 'hello'));

      const streams = await Promise.all(
        Array.from({ length: 4 }, () => open(port, '/logs?follow=true', { headers: AUTH })),
      );
      await Promise.all(
        streams.map((stream) => new Promise((resolve) => stream.once('data', resolve))),
      );

      const fifth = await authed('/logs?follow=true');
      expect(fifth.status).toBe(429);
      expect(ControllerError.parse(fifth.json()).code).toBe('TOO_MANY_STREAMS');
      expect(container.logs).toHaveBeenCalledTimes(4);

      streams[0]?.destroy();
      await vi.waitFor(async () => {
        const retry = await open(port, '/logs?follow=true', { headers: AUTH });
        expect(retry.statusCode).toBe(200);
        retry.destroy();
      });
      for (const stream of streams) stream.destroy();
    });

    it('keeps the other streams alive when one connection fails', async () => {
      container.logs.mockImplementation((_query, signal) => followUntilAborted(signal, 'hello'));
      const doomed = await open(port, '/logs?follow=true', { headers: AUTH });
      const survivor = await open(port, '/logs?follow=true', { headers: AUTH });
      await Promise.all(
        [doomed, survivor].map((s) => new Promise((resolve) => s.once('data', resolve))),
      );

      doomed.socket.destroy();

      await vi.waitFor(async () => expect((await authed('/health')).status).toBe(200));
      expect(survivor.destroyed).toBe(false);
      survivor.destroy();
    });
  });

  describe('shutdown', () => {
    it('closes open log streams and resolves', async () => {
      container.logs.mockImplementation((_query, signal) => followUntilAborted(signal, 'hello'));
      const response = await open(port, '/logs?follow=true', { headers: AUTH });
      await new Promise((resolve) => response.once('data', resolve));
      const ended = new Promise<void>((resolve) => response.once('end', resolve));

      await controller.close();
      await ended;

      expect(response.complete).toBe(true);
    });
  });

  describe('logging', () => {
    it('records method, route, status and duration, and nothing else of the request', async () => {
      await authed('/state?token=abc');
      await send(port, '/secret-path-from-an-attacker');

      const requests = captured
        .lines()
        .filter((line) => (line as { msg: string }).msg === 'request') as Record<string, unknown>[];
      expect(requests).toHaveLength(2);
      expect(requests[0]).toMatchObject({ method: 'GET', route: 'GET /state', status: 400 });
      expect(requests[1]).toMatchObject({ method: 'GET', route: 'unmatched', status: 401 });
      expect(typeof requests[0]?.durationMs).toBe('number');
      expect(captured.output()).not.toContain('token=abc');
      expect(captured.output()).not.toContain('attacker');
    });

    it('names the route for a known path', async () => {
      await authed('/state');

      expect(captured.lines()).toContainEqual(
        expect.objectContaining({ msg: 'request', route: 'GET /state', status: 200 }),
      );
    });
  });
});
