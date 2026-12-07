import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import {
  ContainerState,
  ContainerStats,
  ControllerError,
  LogLine,
  PowerResult,
} from '@dz/shared/controller';
import {
  GenericContainer,
  getContainerRuntimeClient,
  getReaper,
  LABEL_TESTCONTAINERS_SESSION_ID,
  Wait,
  type StartedTestContainer,
} from 'testcontainers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createDockerGameContainer } from './docker-client';
import { createControllerServer, type ControllerServer } from './server';
import { captureLogger } from './test-support/capture-logger';
import { TEST_SECRET } from './test-support/constants';
import { open, send } from './test-support/http-client';

// These tests need a real Docker engine. They run in CI and on any machine that sets
// DZ_DOCKER_TESTS=1 (yarn workspace @dz/controller test:docker); everywhere else they are skipped.
const DOCKER_TESTS = process.env.DZ_DOCKER_TESTS === '1';

// Pinned by tag: a test image with nothing sensitive in it. Bump it by hand when needed.
const IMAGE = 'busybox:1.37';

// One line per second on each stream. The trap makes `sh` leave on SIGTERM at once; as PID 1 it
// would otherwise ignore the signal and every stop would wait for the grace period.
const LOOP =
  'trap "exit 0" TERM; i=0; while true; do i=$((i+1)); echo "dz-out $i"; echo "dz-err $i" >&2; sleep 1 & wait $!; done';

const SOCKET_PATH =
  process.env.DZ_DOCKER_SOCKET ??
  (process.platform === 'win32' ? '\\\\.\\pipe\\docker_engine' : '/var/run/docker.sock');

const AUTH = { authorization: `Bearer ${TEST_SECRET}` };
const OUT_LINE = /^dz-out \d+$/;
const ERR_LINE = /^dz-err \d+$/;

const randomName = (kind: string) => `dz-test-${kind}-${randomUUID().slice(0, 8)}`;

async function startBusybox(name: string): Promise<StartedTestContainer> {
  return new GenericContainer(IMAGE)
    .withName(name)
    .withCommand(['sh', '-c', LOOP])
    .withWaitStrategy(Wait.forLogMessage('dz-out 1'))
    .withStartupTimeout(120_000)
    .start();
}

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, ms = 15_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function parseNdjson(text: string): LogLine[] {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => LogLine.parse(JSON.parse(line)));
}

describe.runIf(DOCKER_TESTS)('the controller against a real Docker', { timeout: 60_000 }, () => {
  const captured = captureLogger();
  const controllers: ControllerServer[] = [];
  let neighborName: string;
  let neighbor: StartedTestContainer;
  let neighborBefore: ContainerState;

  function gameContainer(containerName: string) {
    return createDockerGameContainer({
      socketPath: SOCKET_PATH,
      containerName,
      logger: captured.logger,
    });
  }

  async function startController(containerName: string): Promise<number> {
    const controller = createControllerServer({
      container: gameContainer(containerName),
      secret: TEST_SECRET,
      logger: captured.logger,
    });
    controllers.push(controller);
    await new Promise<void>((resolve) => controller.server.listen(0, '127.0.0.1', resolve));
    return (controller.server.address() as AddressInfo).port;
  }

  beforeAll(async () => {
    neighborName = randomName('neighbor');
    neighbor = await startBusybox(neighborName);
    neighborBefore = await gameContainer(neighborName).inspect();
  }, 180_000);

  afterAll(async () => {
    const after = await gameContainer(neighborName).inspect();
    await neighbor.stop({ timeout: 5_000 });
    // Nothing the tests did to their own target may reach another container.
    expect(neighborBefore.running).toBe(true);
    expect(after.running).toBe(true);
    expect(after.startedAt).toBe(neighborBefore.startedAt);
    expect(after.restartCount).toBe(neighborBefore.restartCount);
  }, 60_000);

  afterEach(async () => {
    await Promise.all(controllers.splice(0).map((controller) => controller.close()));
  });

  describe('with a target container', () => {
    let targetName: string;
    let target: StartedTestContainer;
    let port: number;

    const call = (method: 'GET' | 'POST', path: string) =>
      send(port, path, { method, headers: AUTH });

    async function stateOf() {
      return ContainerState.parse((await call('GET', '/state')).json());
    }

    async function readLogs(query: string) {
      return parseNdjson((await call('GET', `/logs?${query}`)).text);
    }

    beforeEach(async () => {
      targetName = randomName('target');
      target = await startBusybox(targetName);
      port = await startController(targetName);
    }, 120_000);

    afterEach(async () => {
      // A target the test already stopped is only removed here.
      await target.stop({ timeout: 5_000 });
    });

    it('reads the state of a running container', async () => {
      const res = await call('GET', '/state');
      expect(res.status).toBe(200);
      const state = ContainerState.parse(res.json());
      expect(state.status).toBe('running');
      expect(state.running).toBe(true);
      expect(state.startedAt).not.toBeNull();
      expect(state.exitCode).toBeNull();
    });

    it('stops the container, then answers changed false to a second stop', async () => {
      const startedAt = Date.now();
      const first = await call('POST', '/stop');
      expect(first.status).toBe(200);
      expect(PowerResult.parse(first.json())).toEqual({ changed: true });
      // The grace period is 120 s: leaving at once proves the SIGTERM reached the container.
      expect(Date.now() - startedAt).toBeLessThan(20_000);

      const state = await stateOf();
      expect(state.status).toBe('exited');
      expect(state.running).toBe(false);
      expect(state.exitCode).toBe(0);

      const second = await call('POST', '/stop');
      expect(second.status).toBe(200);
      expect(PowerResult.parse(second.json())).toEqual({ changed: false });
    });

    it('starts a stopped container again with a newer start time', async () => {
      const before = await stateOf();
      await call('POST', '/stop');

      const started = await call('POST', '/start');
      expect(PowerResult.parse(started.json())).toEqual({ changed: true });
      const after = await stateOf();
      expect(after.running).toBe(true);
      expect(Date.parse(after.startedAt ?? '')).toBeGreaterThan(Date.parse(before.startedAt ?? ''));

      const again = await call('POST', '/start');
      expect(PowerResult.parse(again.json())).toEqual({ changed: false });
    });

    it('restarts the container, which changes its start time', async () => {
      const before = await stateOf();
      const res = await call('POST', '/restart');
      expect(res.status).toBe(200);
      expect(PowerResult.parse(res.json())).toEqual({ changed: true });

      const after = await stateOf();
      expect(after.running).toBe(true);
      expect(Date.parse(after.startedAt ?? '')).toBeGreaterThan(Date.parse(before.startedAt ?? ''));
    });

    it('reads coherent numbers from a running container', async () => {
      const res = await call('GET', '/stats');
      expect(res.status).toBe(200);
      const stats = ContainerStats.parse(res.json());
      expect(stats.memoryBytes).toBeGreaterThan(0);
      expect(stats.onlineCpus).toBeGreaterThanOrEqual(1);
      expect(stats.cpuPercent).toBeGreaterThanOrEqual(0);
    });

    it('answers 409 CONTAINER_NOT_RUNNING to the stats of a stopped container', async () => {
      await call('POST', '/stop');
      const res = await call('GET', '/stats');
      expect(res.status).toBe(409);
      expect(ControllerError.parse(res.json()).code).toBe('CONTAINER_NOT_RUNNING');
    });

    it('separates stdout from stderr and stamps every line with a time', async () => {
      const lines = await until(
        () => readLogs('tail=10'),
        (found) =>
          found.some((l) => l.stream === 'stdout') && found.some((l) => l.stream === 'stderr'),
      );

      expect(lines.length).toBeGreaterThan(1);
      expect(lines.length).toBeLessThanOrEqual(10);
      for (const line of lines) {
        expect(Number.isNaN(Date.parse(line.at))).toBe(false);
        expect(line.text).toMatch(line.stream === 'stdout' ? OUT_LINE : ERR_LINE);
      }
      expect(lines.some((line) => line.stream === 'stdout')).toBe(true);
      expect(lines.some((line) => line.stream === 'stderr')).toBe(true);
    });

    it('leaves out the lines older than since', async () => {
      await until(
        () => readLogs('tail=10'),
        (found) => found.length >= 2,
      );
      const since = new Date().toISOString();

      const recent = await until(
        () => readLogs(`since=${since}`),
        (found) => found.some((l) => l.stream === 'stdout'),
      );
      const all = await readLogs('tail=100');

      expect(recent.length).toBeGreaterThan(0);
      expect(recent.length).toBeLessThan(all.length);
      // Docker keeps a line stamped at the same millisecond as `since`.
      for (const line of recent) {
        expect(Date.parse(line.at)).toBeGreaterThanOrEqual(Date.parse(since));
      }
    });

    it('follows the log and ends the stream when the container stops', async () => {
      const res = await open(port, '/logs?follow=true&tail=1', { headers: AUTH });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('application/x-ndjson');

      let received = '';
      const finished = (async () => {
        for await (const chunk of res) received += String(chunk);
      })();

      // `tail=1` gives at most one old line: more than that arrived while following.
      await until(
        () => Promise.resolve(parseNdjson(received.slice(0, received.lastIndexOf('\n') + 1))),
        (found) => found.length >= 3,
      );
      expect(
        parseNdjson(received.slice(0, received.lastIndexOf('\n') + 1)).length,
      ).toBeGreaterThanOrEqual(3);

      await call('POST', '/stop');
      await finished;
      expect(res.complete).toBe(true);
    });

    it('answers 404 CONTAINER_NOT_FOUND for a name that does not exist', async () => {
      const missingPort = await startController(randomName('missing'));
      for (const [method, path] of [
        ['GET', '/state'],
        ['GET', '/stats'],
        ['POST', '/start'],
        ['POST', '/stop'],
        ['GET', '/logs'],
      ] as const) {
        const res = await send(missingPort, path, { method, headers: AUTH });
        expect(res.status, `${method} ${path}`).toBe(404);
        expect(ControllerError.parse(res.json()).code).toBe('CONTAINER_NOT_FOUND');
      }
    });
  });

  describe('with a container that has a TTY', () => {
    it('reads the raw stream of the log as stdout', async () => {
      const name = randomName('tty');
      const client = await getContainerRuntimeClient();
      const { sessionId } = await getReaper(client);
      // Testcontainers has no TTY option, so the container is created through its Docker client,
      // labeled with the session so that its cleanup container also removes this one.
      const created = await client.container.dockerode.createContainer({
        Image: IMAGE,
        name,
        Cmd: ['sh', '-c', LOOP],
        Tty: true,
        Labels: { [LABEL_TESTCONTAINERS_SESSION_ID]: sessionId },
      });
      try {
        await created.start();
        const port = await startController(name);

        const lines = await until(
          async () => parseNdjson((await send(port, '/logs?tail=10', { headers: AUTH })).text),
          (found) => found.length >= 2,
        );

        expect(lines.length).toBeGreaterThanOrEqual(2);
        for (const line of lines) {
          expect(line.stream).toBe('stdout');
          expect(line.text).toMatch(/^dz-(out|err) \d+$/);
        }
      } finally {
        await created.remove({ force: true });
      }
    });
  });
});
