import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { type AddressInfo } from 'node:net';
import { type ContainerState, type ContainerStats, type LogLine } from '@dz/shared/controller';
import { afterEach, describe, expect, it } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createCapturedLogger } from '../logger';
import { createHttpControllerClient } from './http-client';

const SECRET = 'segredo-de-teste-que-nunca-deve-aparecer-no-log';
const NOW = '2026-01-01T12:00:00.000Z';

const STATE: ContainerState = {
  status: 'running',
  running: true,
  startedAt: NOW,
  finishedAt: null,
  exitCode: 0,
  oomKilled: false,
  restartCount: 0,
  observedAt: NOW,
};

const STATS: ContainerStats = {
  observedAt: NOW,
  cpuPercent: 12.5,
  onlineCpus: 4,
  memoryBytes: 1024,
  memoryLimitBytes: 4096,
  networkRxBytes: 10,
  networkTxBytes: 20,
};

const line = (text: string, at = NOW): LogLine => ({ stream: 'stdout', at, text });
const ndjson = (...lines: LogLine[]) => lines.map((entry) => `${JSON.stringify(entry)}\n`).join('');

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

interface Fake {
  url: string;
  requests: IncomingMessage[];
}

const servers: Server[] = [];

async function startFake(handler: Handler): Promise<Fake> {
  const requests: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    requests.push(request);
    handler(request, response);
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests };
}

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

function clientFor(
  url: string,
  timeoutsMs?: Parameters<typeof createHttpControllerClient>[0]['timeoutsMs'],
) {
  const captured = createCapturedLogger({ env: 'production', logLevel: 'debug' });
  const client = createHttpControllerClient({
    url,
    secret: SECRET,
    logger: captured.logger,
    timeoutsMs,
  });
  return { client, ...captured };
}

async function expectUnavailable(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe('CONTROLLER_UNAVAILABLE');
  expect((error as AppError).message).not.toContain(SECRET);
}

async function collect(lines: AsyncIterable<LogLine>): Promise<LogLine[]> {
  const result: LogLine[] = [];
  for await (const entry of lines) result.push(entry);
  return result;
}

describe('operations', () => {
  it('sends the secret and validates the state', async () => {
    const fake = await startFake((_request, response) => json(response, 200, STATE));
    const { client } = clientFor(fake.url);

    await expect(client.getState()).resolves.toEqual(STATE);

    const [request] = fake.requests;
    expect(request?.method).toBe('GET');
    expect(request?.url).toBe('/state');
    expect(request?.headers.authorization).toBe(`Bearer ${SECRET}`);
  });

  it.each([
    ['start', 'POST', '/start'],
    ['stop', 'POST', '/stop'],
    ['restart', 'POST', '/restart'],
  ] as const)('calls %s with the contract route', async (operation, method, path) => {
    const fake = await startFake((_request, response) => json(response, 200, { changed: true }));
    const { client } = clientFor(fake.url);

    await expect(client[operation]()).resolves.toEqual({ changed: true });

    expect(fake.requests[0]?.method).toBe(method);
    expect(fake.requests[0]?.url).toBe(path);
  });

  it('returns the statistics of a running container', async () => {
    const fake = await startFake((_request, response) => json(response, 200, STATS));
    const { client } = clientFor(fake.url);

    await expect(client.getStats()).resolves.toEqual(STATS);
  });

  it('turns 409 CONTAINER_NOT_RUNNING into null statistics', async () => {
    const fake = await startFake((_request, response) =>
      json(response, 409, { code: 'CONTAINER_NOT_RUNNING', message: 'stopped' }),
    );
    const { client } = clientFor(fake.url);

    await expect(client.getStats()).resolves.toBeNull();
  });

  it('keeps a base URL that ends with a slash working', async () => {
    const fake = await startFake((_request, response) => json(response, 200, STATE));
    const { client } = clientFor(`${fake.url}/`);

    await client.getState();

    expect(fake.requests[0]?.url).toBe('/state');
  });
});

describe('failures become CONTROLLER_UNAVAILABLE', () => {
  it.each([500, 502, 503])('on a %s answer', async (status) => {
    const fake = await startFake((_request, response) =>
      json(response, status, { code: 'DOCKER_ERROR', message: 'boom' }),
    );
    const { client } = clientFor(fake.url);

    await expectUnavailable(client.getState());
  });

  it('on any other 409, and on statistics errors that are not "not running"', async () => {
    const fake = await startFake((_request, response) =>
      json(response, 409, { code: 'VALIDATION_ERROR', message: 'x' }),
    );
    const { client } = clientFor(fake.url);

    await expectUnavailable(client.getStats());
    await expectUnavailable(client.start());
  });

  it('when the controller is down', async () => {
    const fake = await startFake((_request, response) => json(response, 200, STATE));
    const { client, lines } = clientFor(fake.url);
    for (const server of servers.splice(0)) {
      server.close();
      await once(server, 'close');
    }

    await expectUnavailable(client.getState());
    expect(lines().some((entry) => entry.reason === 'network')).toBe(true);
  });

  it('when the controller does not answer in time, without retrying', async () => {
    const fake = await startFake(() => undefined);
    const { client, lines } = clientFor(fake.url, { default: 50 });

    await expectUnavailable(client.getState());

    expect(fake.requests).toHaveLength(1);
    expect(lines().some((entry) => entry.reason === 'timeout')).toBe(true);
  });

  it.each([
    ['start', { start: 50 }],
    ['stop', { stop: 50 }],
    ['restart', { restart: 50 }],
  ] as const)('uses its own timeout for %s', async (operation, timeouts) => {
    const fake = await startFake(() => undefined);
    const { client } = clientFor(fake.url, { default: 60_000, ...timeouts });

    await expectUnavailable(client[operation]());
  });

  it('on a 401, saying so in the log without the secret', async () => {
    const fake = await startFake((_request, response) =>
      json(response, 401, { code: 'UNAUTHORIZED', message: 'no' }),
    );
    const { client, lines, text } = clientFor(fake.url);

    await expectUnavailable(client.getState());

    expect(lines().some((entry) => entry.level === 50 && entry.status === 401)).toBe(true);
    expect(text()).not.toContain(SECRET);
  });

  it('on a body outside the schema, logging only the field names', async () => {
    const fake = await startFake((_request, response) =>
      json(response, 200, { ...STATE, restartCount: -1, extra: SECRET }),
    );
    const { client, lines, text } = clientFor(fake.url);

    await expectUnavailable(client.getState());

    expect(lines().some((entry) => Array.isArray(entry.fields))).toBe(true);
    expect(text()).not.toContain(SECRET);
  });

  it('on a body that is not JSON', async () => {
    const fake = await startFake((_request, response) => response.end('<html>'));
    const { client } = clientFor(fake.url);

    await expectUnavailable(client.getState());
  });

  it('does not follow a redirect, so the secret never goes elsewhere', async () => {
    const target = await startFake((_request, response) => json(response, 200, STATE));
    const fake = await startFake((_request, response) => {
      response.writeHead(302, { location: `${target.url}/state` });
      response.end();
    });
    const { client } = clientFor(fake.url);

    await expectUnavailable(client.getState());

    expect(target.requests).toHaveLength(0);
  });

  it('never writes the secret to the log, whatever fails', async () => {
    const fake = await startFake((_request, response) => json(response, 500, { code: 'X' }));
    const { client, text } = clientFor(fake.url);

    await client.getState().catch(() => undefined);
    await client.start().catch(() => undefined);
    await client.getStats().catch(() => undefined);

    expect(text()).toContain('controller');
    expect(text()).not.toContain(SECRET);
  });
});

describe('logs', () => {
  it('reads to the end and sends the query', async () => {
    const fake = await startFake((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/x-ndjson' });
      response.end(ndjson(line('a'), line('b')));
    });
    const { client } = clientFor(fake.url);

    const received = await collect(client.logs({ tail: 50, follow: false, since: NOW }));

    expect(received.map((entry) => entry.text)).toEqual(['a', 'b']);
    const url = new URL(fake.requests[0]?.url ?? '', fake.url);
    expect(url.pathname).toBe('/logs');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      tail: '50',
      follow: 'false',
      since: NOW,
    });
    expect(fake.requests[0]?.headers.authorization).toBe(`Bearer ${SECRET}`);
  });

  it('joins a line split across chunks and reads a last line without newline', async () => {
    const fake = await startFake((_request, response) => {
      const text = ndjson(line('first'), line('second'));
      response.write(text.slice(0, 20));
      setTimeout(() => response.end(text.slice(20).trimEnd()), 20);
    });
    const { client } = clientFor(fake.url);

    const received = await collect(client.logs({ tail: 10, follow: false }));

    expect(received.map((entry) => entry.text)).toEqual(['first', 'second']);
  });

  it('delivers lines as they arrive when following, and cancels when abandoned', async () => {
    let release: (() => void) | undefined;
    let response: ServerResponse | undefined;
    const closed = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fake = await startFake((request, serverResponse) => {
      response = serverResponse;
      request.on('close', () => release?.());
      serverResponse.writeHead(200, { 'content-type': 'application/x-ndjson' });
      serverResponse.write(ndjson(line('one')));
    });
    const { client } = clientFor(fake.url, { default: 5_000 });

    const iterator = client.logs({ tail: 10, follow: true })[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value).toMatchObject({ text: 'one' });

    response?.write(ndjson(line('two')));
    const second = await iterator.next();
    expect(second.value).toMatchObject({ text: 'two' });

    await iterator.return?.();
    await closed;
  });

  it('cancels the request when the iterator is closed while waiting for a line', async () => {
    let release: (() => void) | undefined;
    const closed = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fake = await startFake((request, response) => {
      request.on('close', () => release?.());
      response.writeHead(200, { 'content-type': 'application/x-ndjson' });
      response.write(ndjson(line('only')));
    });
    const { client } = clientFor(fake.url);

    const iterator = client.logs({ tail: 10, follow: true })[Symbol.asyncIterator]();
    await iterator.next();
    const waiting = iterator.next();
    await iterator.return?.();

    await expect(waiting).resolves.toMatchObject({ done: true });
    await closed;
  });

  it('does not apply the deadline to a followed stream that is already flowing', async () => {
    let response: ServerResponse | undefined;
    const fake = await startFake((_request, serverResponse) => {
      response = serverResponse;
      serverResponse.writeHead(200, { 'content-type': 'application/x-ndjson' });
      serverResponse.write(ndjson(line('one')));
    });
    const { client } = clientFor(fake.url, { default: 50 });

    const iterator = client.logs({ tail: 10, follow: true })[Symbol.asyncIterator]();
    await iterator.next();
    await new Promise((resolve) => setTimeout(resolve, 120));
    response?.write(ndjson(line('late')));

    await expect(iterator.next()).resolves.toMatchObject({ value: { text: 'late' } });
    await iterator.return?.();
  });

  it('ends normally when the controller closes the stream', async () => {
    const fake = await startFake((_request, response) => {
      response.writeHead(200);
      response.end(ndjson(line('last')));
    });
    const { client } = clientFor(fake.url);

    const received = await collect(client.logs({ tail: 10, follow: true }));

    expect(received).toHaveLength(1);
  });

  it('fails on a line outside the contract', async () => {
    const fake = await startFake((_request, response) => response.end('{"text": 1}\n'));
    const { client } = clientFor(fake.url);

    await expectUnavailable(collect(client.logs({ tail: 10, follow: false })));
  });

  it('fails when the controller answers with an error', async () => {
    const fake = await startFake((_request, response) =>
      json(response, 429, { code: 'TOO_MANY_STREAMS', message: 'x' }),
    );
    const { client } = clientFor(fake.url);

    await expectUnavailable(collect(client.logs({ tail: 10, follow: true })));
  });

  it('fails when the controller is down', async () => {
    const fake = await startFake(() => undefined);
    const { client } = clientFor(fake.url);
    for (const server of servers.splice(0)) {
      server.close();
      await once(server, 'close');
    }

    await expectUnavailable(collect(client.logs({ tail: 10, follow: false })));
  });

  it('times out waiting for the answer of a read to the end', async () => {
    const fake = await startFake(() => undefined);
    const { client } = clientFor(fake.url, { default: 50 });

    await expectUnavailable(collect(client.logs({ tail: 10, follow: false })));
  });
});
