import { ErrorResponse, StartFailureResponse, type Author } from '@dz/shared';
import { type LogLine, type LogsQuery } from '@dz/shared/controller';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app/http';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../../platform/clock';
import { type SimulatorScenario } from '../../platform/config';
import { ControllerSimulator } from '../../platform/controller-client/simulator/simulator';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger/capture';
import { createOperationsRepository } from './operations-repository';
import { noOperations, type OperationPort } from './ports';
import { createObservationsRepository } from './repository';
import { createServerRoutes } from './routes';
import { createStartFailureService } from './start-failure';
import { createSupervisor, type Supervisor } from './supervisor';

const START = new Date('2026-12-08T12:00:00.000Z');
const USER: Author = { kind: 'user', id: 1, name: 'Admin' };
const MINUTE = 60_000;
const DOWNLOAD_LINE = 'Update state (0x3) reconfiguring, progress: 0.00 (0 / 2000)';

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

async function flush() {
  for (let round = 0; round < 12; round += 1) await yieldToEventLoop();
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

interface RigOptions {
  scenario?: SimulatorScenario;
  speed?: number;
  database?: TestDatabase;
  simulator?: ControllerSimulator;
  clock?: ReturnType<typeof createFakeClock>;
  operations?: OperationPort;
  // Lines that come before the ones of the script, in every followed stream.
  firstLines?: string[];
}

function createRig(options: RigOptions = {}) {
  const clock = options.clock ?? createFakeClock(START);
  const simulator =
    options.simulator ??
    new ControllerSimulator({
      clock,
      scenario: options.scenario ?? 'hang',
      speed: options.speed ?? 1,
      sleep: yieldToEventLoop,
    });
  const database = options.database ?? createTestDatabase();
  const operations = createOperationsRepository(database.db);
  const recorded: { actor: unknown; action: string; details?: unknown }[] = [];
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const flaky = { snapshotFails: false };

  const controller = {
    getState: () => simulator.getState(),
    logs: (query: LogsQuery) => {
      if (query.follow === false && flaky.snapshotFails) {
        const broken: AsyncIterable<LogLine> = {
          [Symbol.asyncIterator]: () => ({
            next: () => Promise.reject(new Error('controller down')),
          }),
        };
        return broken;
      }
      const first = options.firstLines;
      if (first === undefined) return simulator.logs(query);
      if (query.follow === false) {
        // What the controller does: everything since, and the last `tail` lines of it.
        return (async function* () {
          const all: LogLine[] = first.map((text) => ({
            stream: 'stdout' as const,
            at: clock.now().toISOString(),
            text,
          }));
          for await (const line of simulator.logs(query)) all.push(line);
          yield* all.slice(-query.tail);
        })();
      }
      return (async function* () {
        for (const text of first)
          yield { stream: 'stdout' as const, at: clock.now().toISOString(), text };
        yield* simulator.logs(query);
      })();
    },
  };

  const supervisor: Supervisor = createSupervisor({
    controller,
    clock,
    events: new EventBus(),
    activity: {
      record: (input) => {
        recorded.push({ actor: input.actor, action: input.action, details: input.details });
        return Promise.resolve();
      },
    },
    observations: createObservationsRepository(database.db),
    operations: options.operations ?? noOperations,
    attempts: operations,
    backup: { status: () => Promise.resolve({ held: false }) },
    writeGuard: createWriteGuard({ ok: true }),
    logger: captured.logger,
    simulated: true,
    repeat: () => () => undefined,
  });
  cleanups.push(() => {
    supervisor.stop();
    simulator.reset();
  });
  if (options.database === undefined) cleanups.push(() => database.cleanup());

  const service = createStartFailureService({ supervisor, failures: operations, controller });

  async function begin(kind: 'start' | 'stop' = 'start') {
    const id = await operations.create({
      kind,
      requestedBy: USER,
      step: kind === 'start' ? 'before_start' : 'controller_stop',
      lockToken: 'token',
      now: clock.now(),
    });
    supervisor.dispatch({
      type: 'operation.started',
      id,
      kind,
      step: kind === 'start' ? 'before_start' : 'controller_stop',
      requestedBy: USER,
    });
    return id;
  }

  // What the executor does for a start: the step that tells the controller, then the controller.
  async function startAttempt() {
    await supervisor.start();
    const id = await begin();
    supervisor.dispatch({ type: 'operation.step', step: 'controller_start' });
    await simulator.start();
    await flush();
    return id;
  }

  return {
    clock,
    simulator,
    database,
    supervisor,
    operations,
    service,
    recorded,
    captured,
    flaky,
    begin,
    startAttempt,
    async tickAt(offsetMs: number) {
      clock.set(new Date(START.getTime() + offsetMs));
      await supervisor.tick();
      await flush();
    },
    // Ticks every two seconds until the condition holds.
    async tickUntil(condition: () => boolean, fromMs = 0, limitMs = 40 * MINUTE) {
      for (let at = fromMs; at <= limitMs && !condition(); at += 2_000) await this.tickAt(at);
      expect(condition()).toBe(true);
    },
    status: () => supervisor.state().status,
    failed: () => supervisor.state().status === 'failed',
    startFailures: () => recorded.filter(({ action }) => action === 'server.start_failed'),
  };
}

describe('the time limit of a start', () => {
  it('fails at 10 minutes, and not before, when the log showed no download', async () => {
    const rig = createRig();
    await rig.startAttempt();

    await rig.tickAt(9 * MINUTE + 59_000);
    expect(rig.status()).toBe('starting');
    await rig.tickAt(10 * MINUTE - 1);
    expect(rig.status()).toBe('starting');
    await rig.tickAt(10 * MINUTE);

    expect(rig.status()).toBe('failed');
    const failure = await rig.service.current();
    expect(failure).toMatchObject({ reason: 'timeout', timeoutMinutes: 10, truncated: false });
    expect(failure?.attemptStartedAt).toBe(START.toISOString());
    expect(failure?.failedAt).toBe(new Date(START.getTime() + 10 * MINUTE).toISOString());
    expect(failure?.lines.length).toBeGreaterThan(0);
    expect(failure?.lines.length).toBeLessThanOrEqual(100);
  });

  it('allows 30 minutes, counted from the start of the attempt, when a download was seen', async () => {
    const rig = createRig({ firstLines: [DOWNLOAD_LINE] });
    await rig.startAttempt();

    // The first reading opens the log stream and the download line comes through it.
    await rig.tickAt(2_000);
    await rig.tickAt(10 * MINUTE);
    await rig.tickAt(29 * MINUTE + 59_000);
    expect(['starting', 'updating']).toContain(rig.status());
    await rig.tickAt(30 * MINUTE);

    expect(rig.status()).toBe('failed');
    expect(await rig.service.current()).toMatchObject({ reason: 'timeout', timeoutMinutes: 30 });
  });

  it('fails at once, with the reason exited, when the game stops during the start', async () => {
    const rig = createRig({ scenario: 'start_fail' });
    await rig.startAttempt();

    await rig.tickUntil(rig.failed, 0, 5 * MINUTE);

    const failure = await rig.service.current();
    expect(failure).toMatchObject({ reason: 'exited', timeoutMinutes: null });
    expect(failure?.lines.join('\n')).toContain('Failed to load the world');
    expect(rig.startFailures()).toEqual([
      {
        actor: 'system',
        action: 'server.start_failed',
        details: { reason: 'exited', timeoutMinutes: null },
      },
    ]);
  });

  it('records the failure as the System, with the reason and no line of the log', async () => {
    const rig = createRig();
    await rig.startAttempt();

    await rig.tickAt(10 * MINUTE);

    expect(rig.startFailures()).toEqual([
      {
        actor: 'system',
        action: 'server.start_failed',
        details: { reason: 'timeout', timeoutMinutes: 10 },
      },
    ]);
  });

  it('has no failure after a stop in the middle of the attempt, even past the limit', async () => {
    const rig = createRig();
    await rig.startAttempt();
    await rig.tickAt(2 * MINUTE);

    rig.supervisor.dispatch({ type: 'operation.finished', ok: true });
    await rig.begin('stop');
    await rig.simulator.stop();
    await rig.tickAt(2 * MINUTE + 2_000);
    await rig.tickAt(15 * MINUTE);

    expect(rig.status()).toBe('off');
    expect(rig.startFailures()).toEqual([]);
    expect(await rig.service.current()).toBeNull();
  });

  it('says "started late" when SERVER STARTED comes after the limit with the container running', async () => {
    // At a tenth of the speed the normal boot takes about 15 minutes.
    const rig = createRig({ scenario: 'normal', speed: 0.1 });
    await rig.startAttempt();

    await rig.tickAt(10 * MINUTE);
    expect(rig.status()).toBe('failed');
    await rig.tickUntil(() => rig.status() === 'on', 10 * MINUTE, 40 * MINUTE);

    expect(rig.recorded.map(({ action }) => action)).toEqual([
      'server.start_failed',
      'server.started_late',
    ]);
    expect(await rig.service.current()).toBeNull();
  });
});

describe('a game that restarts in a loop', () => {
  // The container the dashboard did not start (or whose operation is over): Docker brings it back
  // after each failure, the log never reaches SERVER STARTED, and the restart count keeps rising.
  async function startLoopOutside() {
    const rig = createRig({ scenario: 'restart_loop' });
    await rig.supervisor.start();
    rig.simulator.externalStart();
    await rig.tickAt(0);
    return rig;
  }

  it('is still "Ligando" after the restart before the limit, and "Falhou ao ligar" at the third', async () => {
    const rig = await startLoopOutside();

    // The game dies every 5.5 s: two restarts at 12 s, the third one at 16.5 s.
    await rig.tickAt(12_000);
    expect(rig.status()).toBe('starting');
    await rig.tickAt(16_000);
    expect(rig.status()).toBe('starting');
    await rig.tickAt(17_000);

    expect(rig.status()).toBe('failed');
    expect(rig.supervisor.state().incident).toBeNull();
  });

  it('gives the reason and the last lines of the loop, with no time limit', async () => {
    const rig = await startLoopOutside();

    await rig.tickUntil(rig.failed, 0);

    const failure = await rig.service.current();
    expect(failure).toMatchObject({
      reason: 'restart_loop',
      timeoutMinutes: null,
      attemptStartedAt: START.toISOString(),
    });
    expect(failure?.lines.join('\n')).toContain("Error! App '380870' state is 0x6");
    expect(failure?.lines.length).toBeLessThanOrEqual(100);
    expect(rig.startFailures()).toEqual([
      {
        actor: 'system',
        action: 'server.start_failed',
        details: { reason: 'restart_loop', timeoutMinutes: null },
      },
    ]);
  });

  it('stays "Falhou ao ligar", recording the failure once, while the restarts go on', async () => {
    const rig = await startLoopOutside();
    await rig.tickUntil(rig.failed, 0);
    const failedSince = rig.supervisor.state().statusSince;

    await rig.tickAt(5 * MINUTE);
    await rig.tickAt(5 * MINUTE + 2_000);

    expect(rig.supervisor.state().statusSince).toBe(failedSince);
    expect(rig.startFailures()).toHaveLength(1);
    expect(await rig.service.current()).toMatchObject({ reason: 'restart_loop' });
  });

  it('gives the whole log of the loop to download', async () => {
    const rig = await startLoopOutside();
    await rig.tickUntil(rig.failed, 0);

    const { text, filename } = await rig.service.fullLog();

    expect(text).toContain("Error! App '380870' state is 0x6");
    expect(filename).toBe('falha-ao-ligar-2026-12-08.log');
  });

  it('does not save the loop as the failure of the attempt of an operation', async () => {
    const rig = createRig({ scenario: 'restart_loop' });
    await rig.startAttempt();
    rig.supervisor.dispatch({ type: 'operation.finished', ok: true });

    await rig.tickUntil(rig.failed, 0);

    expect(await rig.operations.latestFailure()).toBeNull();
    expect(await rig.service.current()).toMatchObject({ reason: 'restart_loop' });
  });
});

describe('the API restarting in the middle of an attempt', () => {
  async function restarted(minutesAway: number) {
    const first = createRig({ firstLines: [] });
    const id = await first.startAttempt();
    await first.tickAt(MINUTE);
    first.supervisor.stop();

    first.clock.set(new Date(START.getTime() + minutesAway * MINUTE));
    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
      operations: {
        currentOperation: () => ({
          id,
          kind: 'start',
          step: 'waiting_started',
          requestedBy: USER,
          startedAt: START.toISOString(),
        }),
      },
    });
    await second.supervisor.start();
    await flush();
    return second;
  }

  it('keeps the limit counted from the original start: not yet at minute 8, failed at 10', async () => {
    const rig = await restarted(8);
    expect(rig.status()).toBe('starting');

    await rig.tickAt(9 * MINUTE + 59_000);
    expect(rig.status()).toBe('starting');
    await rig.tickAt(10 * MINUTE);

    expect(rig.status()).toBe('failed');
    expect(await rig.service.current()).toMatchObject({ reason: 'timeout', timeoutMinutes: 10 });
  });

  it('fails when the API comes back, with the lines of the log, if the limit already passed', async () => {
    const rig = await restarted(12);

    expect(rig.status()).toBe('failed');
    const failure = await rig.service.current();
    expect(failure).toMatchObject({ reason: 'timeout', attemptStartedAt: START.toISOString() });
    expect(failure?.lines.length).toBeGreaterThan(0);
  });

  it('still has the failure after another restart of the API', async () => {
    const rig = await restarted(12);
    expect(rig.failed()).toBe(true);
    rig.supervisor.stop();

    const third = createRig({
      database: rig.database,
      simulator: rig.simulator,
      clock: rig.clock,
    });
    await third.supervisor.start();
    await flush();

    // The game still runs: it is the same failed start, not a new start of the container.
    expect(third.status()).toBe('failed');
    expect(third.supervisor.state().incident).toBeNull();
    expect(await third.service.current()).toMatchObject({ reason: 'timeout' });
  });
});

describe('the lines kept of the failure', () => {
  it('come from the memory of the supervisor when the controller does not answer', async () => {
    const rig = createRig();
    await rig.startAttempt();
    await rig.tickAt(MINUTE);
    rig.flaky.snapshotFails = true;

    await rig.tickAt(10 * MINUTE);

    const failure = await rig.service.current();
    expect(failure?.lines.length).toBeGreaterThan(0);
    expect(failure?.lines.join('\n')).toContain('Loading');
    expect(rig.captured.text()).toContain('could not read the log of the failed start');
  });

  it('never carry the value of a password, in the database or in the answer', async () => {
    const rig = createRig({ firstLines: ['Loaded RCONPassword=hunter2 from the settings'] });
    await rig.startAttempt();
    await rig.tickAt(MINUTE);

    await rig.tickAt(30 * MINUTE);

    const stored = await rig.operations.latestFailure();
    expect(JSON.stringify(stored)).not.toContain('hunter2');
    const failure = await rig.service.current();
    expect(JSON.stringify(failure)).not.toContain('hunter2');
  });

  it('keep at most 100, the last ones, and say there were more', async () => {
    const lines = Array.from({ length: 150 }, (_, index) => `line ${index}`);
    const rig = createRig({ firstLines: lines });
    await rig.startAttempt();
    await rig.tickAt(MINUTE);

    await rig.tickAt(10 * MINUTE);

    const failure = await rig.service.current();
    expect(failure?.lines).toHaveLength(100);
    expect(failure?.truncated).toBe(true);
  });
});

describe('GET /api/server/start-failure', () => {
  function appOf(rig: ReturnType<typeof createRig>) {
    const app = buildApp({
      routes: [
        createServerRoutes({
          supervisor: rig.supervisor,
          executor: { run: () => Promise.reject(new Error('not used here')) },
          players: { refresh: () => Promise.reject(new Error('not used here')) },
          startFailure: rig.service,
        }),
      ],
    });
    cleanups.push(() => void app.close());
    return app;
  }

  it('answers null outside the failed state', async () => {
    const rig = createRig();
    await rig.supervisor.start();

    const response = await appOf(rig).inject({ method: 'GET', url: '/api/server/start-failure' });

    expect(response.statusCode).toBe(200);
    expect(StartFailureResponse.parse(response.json())).toEqual({ failure: null });
  });

  it('answers the reason, the times and at most 100 lines, as the schema says', async () => {
    const rig = createRig({ firstLines: Array.from({ length: 120 }, (_, i) => `line ${i}`) });
    await rig.startAttempt();
    await rig.tickAt(10 * MINUTE);

    const response = await appOf(rig).inject({ method: 'GET', url: '/api/server/start-failure' });

    const { failure } = StartFailureResponse.parse(response.json());
    expect(failure).toMatchObject({ reason: 'timeout', timeoutMinutes: 10 });
    expect(failure?.lines.length).toBeLessThanOrEqual(100);
  });
});

describe('GET /api/server/start-failure/log', () => {
  function appOf(rig: ReturnType<typeof createRig>) {
    const app = buildApp({
      routes: [
        createServerRoutes({
          supervisor: rig.supervisor,
          executor: { run: () => Promise.reject(new Error('not used here')) },
          players: { refresh: () => Promise.reject(new Error('not used here')) },
          startFailure: rig.service,
        }),
      ],
    });
    cleanups.push(() => void app.close());
    return app;
  }

  it('answers the sanitized log of the attempt as a text to open in the browser', async () => {
    const rig = createRig({ firstLines: ['Loaded RCONPassword=hunter2 now'] });
    await rig.startAttempt();
    await rig.tickAt(MINUTE);
    await rig.tickAt(30 * MINUTE);

    const response = await appOf(rig).inject({
      method: 'GET',
      url: '/api/server/start-failure/log',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(response.headers['content-disposition']).toBe(
      'inline; filename="falha-ao-ligar-2026-12-08.log"',
    );
    expect(response.body).toContain('Loading the mod list');
    expect(response.body).toContain('[oculto]');
    expect(response.body).not.toContain('hunter2');
  });

  it('answers 404 when there is no failed start', async () => {
    const rig = createRig();
    await rig.supervisor.start();

    const response = await appOf(rig).inject({
      method: 'GET',
      url: '/api/server/start-failure/log',
    });

    expect(response.statusCode).toBe(404);
    expect(ErrorResponse.parse(response.json()).code).toBe('NOT_FOUND');
  });

  it('answers 503 when the controller does not answer', async () => {
    const rig = createRig();
    await rig.startAttempt();
    await rig.tickAt(10 * MINUTE);
    rig.flaky.snapshotFails = true;

    const response = await appOf(rig).inject({
      method: 'GET',
      url: '/api/server/start-failure/log',
    });

    expect(response.statusCode).toBe(503);
    expect(ErrorResponse.parse(response.json()).code).toBe('CONTROLLER_UNAVAILABLE');
  });
});
