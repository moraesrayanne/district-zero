import type { AddressInfo } from 'node:net';

import { STOP_GRACE_SECONDS } from '@dz/shared/controller';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDockerGameContainer, DOCKER_API_VERSION } from './docker-client';
import { createControllerServer, type ControllerServer } from './server';
import { captureLogger } from './test-support/capture-logger';
import { TEST_CONTAINER, TEST_SECRET } from './test-support/constants';
import { inspectResponse, logFrame, statsResponse } from './test-support/docker-fixtures';
import { reply, startFakeDocker, type FakeDocker } from './test-support/fake-docker';
import { send, type RawOptions } from './test-support/http-client';

// Every request the controller may send to Docker, as "method path [query parameter names]".
// Adding an operation to the controller means changing this list, which the PR review then sees.
const ALLOWED_DOCKER_REQUESTS = [
  `GET /${DOCKER_API_VERSION}/containers/<name>/json`,
  `GET /${DOCKER_API_VERSION}/containers/<name>/stats [stream]`,
  `POST /${DOCKER_API_VERSION}/containers/<name>/start`,
  `POST /${DOCKER_API_VERSION}/containers/<name>/stop [t]`,
  `POST /${DOCKER_API_VERSION}/containers/<name>/restart [t]`,
  `GET /${DOCKER_API_VERSION}/containers/<name>/logs [follow, since, stderr, stdout, tail, timestamps]`,
];

const SINCE = '2026-12-07T12:00:00.000Z';
const AUTH = { authorization: `Bearer ${TEST_SECRET}` };

interface Attempt {
  method: string;
  path: string;
  options?: RawOptions;
}

const get = (path: string, options?: RawOptions): Attempt => ({ method: 'GET', path, options });
const post = (path: string, options?: RawOptions): Attempt => ({ method: 'POST', path, options });

// What the contract lets through to Docker: every route, with every shape of the logs query.
const LEGITIMATE: Attempt[] = [
  get('/health'),
  get('/state'),
  get('/stats'),
  post('/start'),
  post('/stop'),
  post('/restart'),
  get('/logs'),
  get('/logs?tail=1'),
  get('/logs?tail=5000'),
  get('/logs?follow=true'),
  get('/logs?follow=false&tail=10'),
  get(`/logs?since=${SINCE}`),
  get(`/logs?tail=50&follow=true&since=${SINCE}`),
];

// Variations that try to reach another route, another container or another Docker endpoint.
const ESCAPES: Attempt[] = [
  get('/state/../start'),
  post('/state/../start'),
  post('/start/../stop'),
  get('/state%2F..%2Fstart'),
  post('/start%2F..%2F..%2Fcontainers%2Fother%2Fstop'),
  get('/%2e%2e/state'),
  get('//state'),
  get('///logs'),
  get('/state/'),
  get('/State'),
  get('/STATE'),
  get('/state;x=1'),
  get('/state#fragment'),
  get('/state?container=other'),
  get('/state?name=other&id=other'),
  get('/stats?stream=true'),
  get('/stats?container=other'),
  post('/start?t=1'),
  post('/stop?t=0'),
  post('/stop?t=1&container=other'),
  post('/restart?t=1'),
  get('/logs?container=other'),
  get('/logs?name=other'),
  get('/logs?tail=1&container=other'),
  get(`/logs?since=${SINCE}&container=other`),
  get('/logs?tail=1/../../x'),
  get('/logs?since=../../x'),
  get('/logs?stdout=0&stderr=0'),
  get('/logs?timestamps=0'),
  get('/containers/other/json'),
  get('/containers/other/start'),
  post('/containers/other/stop'),
  get(`/${DOCKER_API_VERSION}/containers/other/json`),
  post(`/${DOCKER_API_VERSION}/containers/other/start`),
  post('/exec'),
  post('/containers/create'),
  get('/images/json'),
  get('/version'),
  get('/_ping'),
  { method: 'DELETE', path: '/state' },
  { method: 'PUT', path: '/stop' },
  { method: 'PATCH', path: '/logs' },
  { method: 'HEAD', path: '/state' },
  { method: 'OPTIONS', path: '/logs' },
  post('/state'),
  get('/stop'),
  get('/start'),
  get('/restart'),
  post('/logs'),
  get('/state', {
    headers: {
      'x-container': 'other',
      'x-docker-container': 'other',
      'x-forwarded-for': 'other',
      host: 'other',
    },
  }),
  post('/start', {
    body: '{"container":"other"}',
    headers: { 'content-type': 'application/json' },
  }),
  post('/stop', { body: 't=0', headers: { 'content-type': 'application/x-www-form-urlencoded' } }),
  post('/restart', { headers: { 'transfer-encoding': 'chunked' }, body: '0\r\n\r\n' }),
];

function normalize(seen: FakeDocker['seen']): {
  summary: string[];
  names: Set<string>;
  graces: Set<string>;
} {
  const queryNames = new Map<string, Set<string>>();
  const names = new Set<string>();
  const graces = new Set<string>();
  for (const { method, url } of seen) {
    const queryStart = url.indexOf('?');
    const path = queryStart === -1 ? url : url.slice(0, queryStart);
    const query = new URLSearchParams(queryStart === -1 ? '' : url.slice(queryStart + 1));

    const segments = path.split('/');
    // ['', 'v1.44', 'containers', '<name>', '<route>']
    names.add(segments[3] ?? '');
    const key = `${method} ${[...segments.slice(0, 3), '<name>', ...segments.slice(4)].join('/')}`;

    const known = queryNames.get(key) ?? new Set<string>();
    for (const name of query.keys()) known.add(name);
    queryNames.set(key, known);
    if (['stop', 'restart'].includes(segments[4] ?? '')) graces.add(query.get('t') ?? 'missing');
  }
  const summary = [...queryNames]
    .map(([key, params]) => (params.size === 0 ? key : `${key} [${[...params].sort().join(', ')}]`))
    .sort();
  return { summary, names, graces };
}

describe('the requests the controller sends to Docker', () => {
  const captured = captureLogger();
  let docker: FakeDocker;
  let controller: ControllerServer;

  beforeAll(async () => {
    docker = await startFakeDocker((req, res) => {
      const route = (req.url ?? '').split('?')[0]?.split('/')[4];
      if (route === 'json') return reply(res, 200, inspectResponse());
      if (route === 'stats') return reply(res, 200, statsResponse());
      if (route === 'logs') {
        res.writeHead(200).end(logFrame('stdout', '2026-12-07T12:00:00.000000000Z line\n'));
        return;
      }
      reply(res, 204);
    });
    controller = createControllerServer({
      container: createDockerGameContainer({
        socketPath: docker.socketPath,
        containerName: TEST_CONTAINER,
        logger: captured.logger,
      }),
      secret: TEST_SECRET,
      logger: captured.logger,
    });
    await new Promise<void>((resolve) => controller.server.listen(0, '127.0.0.1', resolve));
    const { port } = controller.server.address() as AddressInfo;

    for (const attempt of LEGITIMATE) {
      await fire(port, attempt, true);
      await fire(port, attempt, false);
    }
    for (const attempt of ESCAPES) {
      await fire(port, attempt, true);
      await fire(port, attempt, false);
    }
  });

  afterAll(async () => {
    await controller.close();
    await docker.close();
  });

  async function fire(port: number, { method, path, options }: Attempt, authorized: boolean) {
    const headers = { ...(authorized ? AUTH : {}), ...options?.headers };
    await send(port, path, { ...options, method, headers });
  }

  it('sends only the six requests of the list, whatever the HTTP client asks for', () => {
    expect(normalize(docker.seen).summary).toEqual([...ALLOWED_DOCKER_REQUESTS].sort());
  });

  it('always names the container of the configuration', () => {
    expect([...normalize(docker.seen).names]).toEqual([TEST_CONTAINER]);
  });

  it('always stops and restarts with a grace period of 120 seconds', () => {
    expect(STOP_GRACE_SECONDS).toBe(120);
    expect([...normalize(docker.seen).graces]).toEqual(['120']);
  });
});
