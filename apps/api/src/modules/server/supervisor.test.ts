import { ServerState, type Author } from '@dz/shared';
import { type ServerProgressEvent, type ServerStateEvent, type DzEvent } from '@dz/shared/events';
import { type LogLine, type LogsQuery } from '@dz/shared/controller';
import { afterEach, describe, expect, it } from 'vitest';
import { type LogMarker } from '../../core/log-markers';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../../platform/clock';
import { type SimulatorScenario } from '../../platform/config';
import { ControllerSimulator } from '../../platform/controller-client/simulator/simulator';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger/capture';
import { buildApp } from '../../app/http';
import { type GameVersionSource } from './game-version';
import { noOperations, type OperationPort } from './ports';
import { createObservationsRepository } from './repository';
import { createServerRoutes } from './routes';
import { createSupervisor, type Supervisor } from './supervisor';

const START = new Date('2026-12-08T12:00:00.000Z');
const USER: Author = { kind: 'user', id: 1, name: 'Admin' };
const PLAYER_LINE =
  'LOG  : General      f:0 st:1,2,3> Steam client 76561190000000001 is initiating a connection..';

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
  playerLineFirst?: boolean;
  gameVersion?: GameVersionSource;
}

// The real simulator and the real database and bus, with a fake clock that the test moves.
function createRig(options: RigOptions = {}) {
  const clock = options.clock ?? createFakeClock(START);
  const simulator =
    options.simulator ??
    new ControllerSimulator({
      clock,
      scenario: options.scenario ?? 'normal',
      speed: options.speed ?? 1,
      sleep: yieldToEventLoop,
    });
  const database = options.database ?? createTestDatabase();
  const events = new EventBus();
  const published: { event: DzEvent; atMs: number }[] = [];
  events.subscribe((event) => published.push({ event, atMs: clock.now().getTime() }));
  const recorded: { actor: unknown; action: string }[] = [];
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const flaky = { stateFails: false, logsFail: 0 };

  const controller = {
    getState: () =>
      flaky.stateFails ? Promise.reject(new Error('controller down')) : simulator.getState(),
    logs: (query: LogsQuery) => {
      if (flaky.logsFail > 0) {
        flaky.logsFail -= 1;
        const broken: AsyncIterable<LogLine> = {
          [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('stream broke')) }),
        };
        return broken;
      }
      if (options.playerLineFirst !== true) return simulator.logs(query);
      return (async function* () {
        yield { stream: 'stdout' as const, at: clock.now().toISOString(), text: PLAYER_LINE };
        yield* simulator.logs(query);
      })();
    },
  };

  const supervisor: Supervisor = createSupervisor({
    controller,
    clock,
    events,
    activity: {
      record: (input) => {
        recorded.push({ actor: input.actor, action: input.action });
        return Promise.resolve();
      },
    },
    observations: createObservationsRepository(database.db),
    operations: options.operations ?? noOperations,
    backup: { status: () => Promise.resolve({ held: false }) },
    writeGuard: createWriteGuard({ ok: true }),
    logger: captured.logger,
    simulated: true,
    ...(options.gameVersion === undefined ? {} : { gameVersion: options.gameVersion }),
    repeat: () => () => undefined,
  });
  cleanups.push(() => {
    supervisor.stop();
    // An empty container ends the simulator's follow loop, which would spin on the fake sleep.
    simulator.reset();
  });
  if (options.database === undefined) cleanups.push(() => database.cleanup());

  const states = () =>
    published.flatMap(({ event }) => (event.type === 'server.state' ? [event] : []));
  const progress = () =>
    published.flatMap(({ event }) => (event.type === 'server.progress' ? [event] : []));

  return {
    clock,
    simulator,
    database,
    supervisor,
    recorded,
    captured,
    flaky,
    published,
    states: (): ServerStateEvent[] => states(),
    progress: (): ServerProgressEvent[] => progress(),
    // The sequence of what the panel was shown, without the repeats that only changed a detail.
    path: () =>
      states()
        .map(({ data }) => `${data.status}:${data.step ?? '-'}`)
        .filter((entry, index, all) => entry !== all[index - 1]),
    async advance(milliseconds: number) {
      clock.advance(milliseconds);
      await supervisor.tick();
      await flush();
    },
    async advanceUntil(condition: () => boolean, stepMs = 2_000, limit = 80) {
      for (let index = 0; index < limit && !condition(); index += 1) {
        await this.advance(stepMs);
      }
      expect(condition()).toBe(true);
    },
    isOn: () => supervisor.state().status === 'on',
  };
}

type Rig = ReturnType<typeof createRig>;

const startedByDashboard = {
  type: 'operation.started',
  id: 1,
  kind: 'start',
  step: 'controller_start',
  requestedBy: USER,
} as const;

async function bootToOn(rig: Rig, fromDashboard = false) {
  await rig.supervisor.start();
  if (fromDashboard) rig.supervisor.dispatch(startedByDashboard);
  await rig.simulator.start();
  await rig.advanceUntil(rig.isOn);
}

describe('a normal startup', () => {
  it('shows each step once, then on', async () => {
    const rig = createRig();

    await bootToOn(rig, true);

    const keys = rig.states().map(({ data }) => `${data.status}:${data.step ?? '-'}`);
    expect(keys).toEqual(['off:-', 'starting:init', 'starting:loadWorld', 'on:ready']);
    expect(rig.states().every(({ data }) => ServerState.safeParse(data).success)).toBe(true);
    expect(rig.supervisor.state().externalStart).toBe(false);
    expect(rig.recorded).toEqual([]);
  });

  it('hands each marker of the log to whoever listens, in order, even when a listener throws', async () => {
    const rig = createRig();
    const kinds: LogMarker[] = [];
    rig.supervisor.onMarker(() => {
      throw new Error('a listener that breaks');
    });
    rig.supervisor.onMarker((marker) => kinds.push(marker));

    await bootToOn(rig, true);

    expect(kinds.map((marker) => marker.kind)).toEqual([
      'load.step',
      'mod.loaded',
      'mod.loaded',
      'load.step',
      'server.started',
    ]);
    expect(kinds.filter((marker) => marker.kind === 'mod.loaded')).toEqual([
      { kind: 'mod.loaded', modId: 'SampleMapMod' },
      { kind: 'mod.loaded', modId: 'SampleVehicleMod' },
    ]);
    expect(rig.captured.text()).toContain('a listener of the log markers failed');
  });

  it('keeps the last lines of the startup in memory only, and not in the application log', async () => {
    const rig = createRig({ playerLineFirst: true });

    await bootToOn(rig, true);

    expect(rig.supervisor.recentLines().at(-1)).toContain('SERVER STARTED');
    expect(rig.supervisor.recentLines()).toContain(PLAYER_LINE);
    expect(rig.captured.text()).not.toContain('76561190');
    expect(JSON.stringify(rig.states())).not.toContain('76561190');
    expect(rig.recorded.map((entry) => entry.action)).toEqual([]);
  });
});

describe('an update of the game', () => {
  it('shows updating with the progress, then the load steps and on', async () => {
    const rig = createRig({ scenario: 'update' });

    await bootToOn(rig, true);

    expect(rig.path()).toEqual([
      'off:-',
      'starting:init',
      'updating:update',
      'starting:loadWorld',
      'on:ready',
    ]);
    const percents = rig.states().flatMap(({ data }) => data.progress?.percent ?? []);
    expect(percents).toEqual([20]);
    expect(rig.progress().map(({ data }) => data.percent)).toEqual([40, 60, 80, 100]);
  });

  it('publishes the progress at most once a second', async () => {
    const rig = createRig({ scenario: 'update', speed: 40 });
    await rig.supervisor.start();
    rig.supervisor.dispatch(startedByDashboard);
    await rig.simulator.start();

    for (let index = 0; index < 8; index += 1) await rig.advance(400);

    const times = rig.published
      .filter(({ event }) => event.type === 'server.progress')
      .map(({ atMs }) => atMs);
    expect(times.length).toBeGreaterThan(0);
    expect(times.length).toBeLessThan(4);
    times.slice(1).forEach((at, index) => {
      expect(at - (times[index] ?? 0)).toBeGreaterThanOrEqual(1_000);
    });
  });
});

describe('what happens without the dashboard', () => {
  it('shows a server started outside the dashboard and records it as the System', async () => {
    const rig = createRig();
    await rig.supervisor.start();

    await rig.simulator.start();
    await rig.advance(2_000);

    expect(rig.supervisor.state()).toMatchObject({ status: 'starting', externalStart: true });
    await rig.advanceUntil(rig.isOn);
    expect(rig.supervisor.state().externalStart).toBe(true);
    expect(rig.recorded).toEqual([{ actor: 'system', action: 'server.external_start' }]);
  });

  it('gives "failed" to a game started outside the dashboard that never says it is ready', async () => {
    const rig = createRig({ scenario: 'hang' });
    await rig.supervisor.start();
    await rig.simulator.start();
    await rig.advance(2_000);
    expect(rig.supervisor.state()).toMatchObject({ status: 'starting', externalStart: true });

    await rig.advance(9 * 60_000);
    expect(rig.supervisor.state().status).toBe('starting');
    await rig.advance(2 * 60_000);

    expect(rig.supervisor.state().status).toBe('failed');
    expect(rig.recorded.map((entry) => entry.action)).toContain('server.start_failed');
  });

  it('shows "problem" when the container dies and the unexpected restart when it comes back', async () => {
    const rig = createRig();
    await bootToOn(rig);

    rig.simulator.kill();
    await rig.advance(2_000);

    expect(rig.supervisor.state()).toMatchObject({
      status: 'problem',
      incident: { kind: 'unexpected_stop' },
    });

    await rig.simulator.start();
    await rig.advance(2_000);

    expect(rig.supervisor.state()).toMatchObject({
      status: 'starting',
      incident: { kind: 'unexpected_restart' },
    });
    expect(rig.recorded).toEqual([
      { actor: 'system', action: 'server.external_start' },
      { actor: 'system', action: 'server.unexpected_stop' },
      { actor: 'system', action: 'server.unexpected_restart' },
    ]);
  });

  it('takes the restart that Docker does by itself for an unexpected restart', async () => {
    const rig = createRig({ scenario: 'crash' });
    await bootToOn(rig);

    await rig.advanceUntil(() => rig.supervisor.state().incident !== null, 5_000, 40);

    expect(rig.supervisor.state().incident?.kind).toBe('unexpected_restart');
    expect(rig.recorded.map((entry) => entry.action)).toContain('server.unexpected_restart');
  });

  it('never calls a stop asked by the dashboard "problem"', async () => {
    const rig = createRig();
    await bootToOn(rig, true);

    rig.supervisor.dispatch({ type: 'operation.finished', ok: true });
    rig.supervisor.dispatch({
      ...startedByDashboard,
      id: 2,
      kind: 'stop',
      step: 'controller_stop',
    });
    await rig.simulator.stop();
    await rig.advance(2_000);

    expect(rig.supervisor.state()).toMatchObject({ status: 'off', incident: null });
  });
});

describe('a status that does not fit the container', () => {
  it('puts "stopping" with nobody operating back in line with the running container, and says it once', async () => {
    const rig = createRig();
    await bootToOn(rig, true);
    rig.supervisor.dispatch({ type: 'operation.finished', ok: true });
    rig.supervisor.dispatch({
      ...startedByDashboard,
      id: 2,
      kind: 'stop',
      step: 'controller_stop',
    });
    // The operation ended and the status stayed behind, with the game running all along.
    rig.supervisor.dispatch({ type: 'operation.finished', ok: true });
    expect(rig.supervisor.state()).toMatchObject({ status: 'stopping', operation: null });

    await rig.advance(2_000);
    await rig.advance(2_000);
    expect(rig.supervisor.state().status).toBe('stopping');
    await rig.advance(2_000);

    expect(rig.supervisor.state().status).not.toBe('stopping');
    await rig.advanceUntil(rig.isOn);
    expect(rig.recorded).toEqual([{ actor: 'system', action: 'server.changed_outside' }]);
    // With the marker read again in this run, the players list can trust the game is ready.
    expect(rig.supervisor.gameRun()).toMatchObject({ kind: 'running', ready: true });
  });

  it('gives a start that has no saved attempt the same time limit of 10 minutes', async () => {
    const operations: OperationPort = {
      currentOperation: () => ({
        id: 1,
        kind: 'start',
        step: 'waiting_started',
        requestedBy: USER,
        startedAt: START.toISOString(),
      }),
    };
    const rig = createRig({ scenario: 'hang', operations });
    await rig.simulator.start();
    await rig.supervisor.start();

    await rig.advance(9 * 60_000);
    expect(rig.supervisor.state().status).toBe('starting');
    await rig.advance(61_000);

    expect(rig.supervisor.state().status).toBe('failed');
  });
});

describe('contact with the controller', () => {
  it('says there is no information after three failed readings and comes back with the real state', async () => {
    const rig = createRig();
    await bootToOn(rig);

    rig.flaky.stateFails = true;
    await rig.advance(2_000);
    await rig.advance(2_000);
    expect(rig.supervisor.state().status).toBe('on');
    await rig.advance(2_000);
    expect(rig.supervisor.state()).toMatchObject({ status: 'offline', controller: 'unreachable' });

    rig.flaky.stateFails = false;
    await rig.advance(2_000);

    expect(rig.supervisor.state()).toMatchObject({ status: 'on', controller: 'ok' });
    expect(rig.recorded.map((entry) => entry.action)).not.toContain('server.unexpected_stop');
  });

  it('opens the log stream again after it fails, waiting a little', async () => {
    const rig = createRig();
    rig.flaky.logsFail = 1;

    await bootToOn(rig, true);

    expect(rig.supervisor.state().status).toBe('on');
    expect(rig.captured.text()).toContain('the game log stream failed');
  });
});

describe('the API restarting', () => {
  it('comes back showing "on", with no false "problem" and nothing recorded', async () => {
    const first = createRig();
    await bootToOn(first, true);
    await flush();
    first.supervisor.stop();

    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
    });
    await second.supervisor.start();
    await flush();

    expect(second.supervisor.state()).toMatchObject({
      status: 'on',
      incident: null,
      externalStart: false,
    });
    expect(second.recorded).toEqual([]);
  });

  it('resumes at the step it was in, with no incident', async () => {
    const first = createRig();
    await first.supervisor.start();
    first.supervisor.dispatch(startedByDashboard);
    await first.simulator.start();
    await first.advanceUntil(() => first.supervisor.state().step === 'loadWorld');
    first.supervisor.stop();

    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
    });
    await second.supervisor.start();
    await flush();

    expect(second.supervisor.state()).toMatchObject({
      status: 'starting',
      step: 'loadWorld',
      incident: null,
      externalStart: false,
    });
    await second.advanceUntil(second.isOn);
  });

  it('shows an unexpected restart when the container started again while the API was away', async () => {
    const first = createRig();
    await bootToOn(first, true);
    first.supervisor.stop();
    first.simulator.kill();
    first.clock.advance(5_000);
    await first.simulator.start();

    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
    });
    await second.supervisor.start();

    expect(second.supervisor.state()).toMatchObject({
      status: 'starting',
      incident: { kind: 'unexpected_restart' },
    });
    expect(second.recorded).toEqual([{ actor: 'system', action: 'server.unexpected_restart' }]);
  });

  it('shows "problem" when the last saved state was on and the container is stopped', async () => {
    const first = createRig();
    await bootToOn(first, true);
    first.supervisor.dispatch({ type: 'operation.finished', ok: true });
    first.supervisor.stop();
    first.simulator.kill();

    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
    });
    await second.supervisor.start();

    expect(second.supervisor.state()).toMatchObject({
      status: 'problem',
      incident: { kind: 'unexpected_stop' },
    });
  });

  it('takes the operation that was running as part of the state', async () => {
    const operations: OperationPort = {
      currentOperation: () => ({
        id: 9,
        kind: 'restart',
        step: 'waiting_started',
        requestedBy: USER,
        startedAt: START.toISOString(),
      }),
    };
    const rig = createRig({ operations });

    await rig.supervisor.start();

    expect(rig.supervisor.state().operation).toMatchObject({ id: 9, kind: 'restart' });
  });
});

describe('how long the server has been on', () => {
  it('counts from the SERVER STARTED of the log, and ends when the server stops', async () => {
    const rig = createRig();
    await bootToOn(rig, true);

    const state = rig.supervisor.state();
    const since = Date.parse(state.onlineSince ?? '');
    expect(state.onlineSinceApprox).toBe(false);
    expect(since).toBeGreaterThan(START.getTime());
    expect(since).toBeLessThanOrEqual(rig.clock.now().getTime());

    rig.supervisor.dispatch({ type: 'operation.finished', ok: true });
    rig.supervisor.dispatch({
      ...startedByDashboard,
      id: 2,
      kind: 'stop',
      step: 'controller_stop',
    });
    await rig.simulator.stop();
    await rig.advance(2_000);

    expect(rig.supervisor.state()).toMatchObject({
      status: 'off',
      onlineSince: null,
      onlineSinceApprox: false,
    });
  });

  it('is null in every status but on', async () => {
    const rig = createRig();
    await rig.supervisor.start();
    expect(rig.supervisor.state().onlineSince).toBeNull();

    await rig.simulator.start();
    await rig.advance(2_000);

    expect(rig.supervisor.state()).toMatchObject({ status: 'starting', onlineSince: null });
  });

  it('is kept through a restart of the API, with the same container', async () => {
    const first = createRig();
    await bootToOn(first, true);
    await flush();
    const before = first.supervisor.state().onlineSince;
    first.supervisor.stop();

    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
    });
    await second.supervisor.start();
    await flush();

    expect(second.supervisor.state()).toMatchObject({
      status: 'on',
      onlineSince: before,
      onlineSinceApprox: false,
    });
  });

  it('dates by the start of the container, and says so, a run that was on with no moment saved', async () => {
    const first = createRig();
    await bootToOn(first, true);
    await flush();
    first.supervisor.stop();
    first.database.client
      .prepare('UPDATE server_observations SET online_since = NULL, online_since_approx = 0')
      .run();

    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
    });
    await second.supervisor.start();
    await flush();

    expect(second.supervisor.state()).toMatchObject({
      status: 'on',
      onlineSince: START.toISOString(),
      onlineSinceApprox: true,
    });
  });
});

describe('the version of the game', () => {
  const gameOf = (buildId: string) => ({
    buildId,
    branch: 'example-branch',
    updatedAt: '2026-12-05T20:00:00.000Z',
  });

  function sourceOf(initial: ReturnType<typeof gameOf> | null) {
    const current: { value: ReturnType<typeof gameOf> | null; reads: number } = {
      value: initial,
      reads: 0,
    };
    const source: GameVersionSource = {
      read: () => {
        current.reads += 1;
        return Promise.resolve(current.value);
      },
    };
    return { current, source };
  }

  it('is read when the API starts, with the server off', async () => {
    const { source } = sourceOf(gameOf('1000001'));
    const rig = createRig({ gameVersion: source });

    await rig.supervisor.start();

    expect(rig.supervisor.state()).toMatchObject({ status: 'off', game: gameOf('1000001') });
  });

  it('says it does not know when there is no file and nothing was ever read', async () => {
    const rig = createRig({ gameVersion: sourceOf(null).source });

    await rig.supervisor.start();

    expect(rig.supervisor.state().game).toBeNull();
  });

  it('is read again when the server finishes loading, so an update shows when it ends', async () => {
    const { current, source } = sourceOf(gameOf('1000001'));
    const rig = createRig({ gameVersion: source });
    await rig.supervisor.start();
    rig.supervisor.dispatch(startedByDashboard);
    await rig.simulator.start();
    await rig.advance(2_000);
    current.value = gameOf('1000002');

    await rig.advanceUntil(rig.isOn);
    await flush();

    expect(rig.supervisor.state().game).toEqual(gameOf('1000002'));
  });

  it('keeps the last version when the file cannot be read any more', async () => {
    const { current, source } = sourceOf(gameOf('1000001'));
    const rig = createRig({ gameVersion: source });
    await bootToOn(rig, true);
    current.value = null;

    rig.supervisor.dispatch({ type: 'operation.finished', ok: true });
    rig.supervisor.dispatch({
      ...startedByDashboard,
      id: 2,
      kind: 'stop',
      step: 'controller_stop',
    });
    await rig.simulator.stop();
    await rig.advance(2_000);

    expect(rig.supervisor.state().game).toEqual(gameOf('1000001'));
  });

  it('is kept through a restart of the API even when the file is gone', async () => {
    const first = createRig({ gameVersion: sourceOf(gameOf('1000001')).source });
    await bootToOn(first, true);
    await flush();
    first.supervisor.stop();

    const second = createRig({
      database: first.database,
      simulator: first.simulator,
      clock: first.clock,
      gameVersion: sourceOf(null).source,
    });
    await second.supervisor.start();

    expect(second.supervisor.state().game).toEqual(gameOf('1000001'));
  });
});

describe('GET /api/server', () => {
  it('answers a body that passes the ServerState schema', async () => {
    const rig = createRig();
    await bootToOn(rig, true);
    const app = buildApp({
      routes: [
        createServerRoutes({
          supervisor: rig.supervisor,
          executor: { run: () => Promise.reject(new Error('not used here')) },
          players: { refresh: () => Promise.reject(new Error('not used here')) },
          startFailure: {
            current: () => Promise.resolve(null),
            fullLog: () => Promise.reject(new Error('not used here')),
          },
        }),
      ],
    });
    cleanups.push(() => void app.close());

    const response = await app.inject({ method: 'GET', url: '/api/server' });

    expect(response.statusCode).toBe(200);
    expect(ServerState.parse(response.json())).toMatchObject({
      status: 'on',
      simulated: true,
      game: null,
      onlineSinceApprox: false,
    });
    expect(ServerState.parse(response.json()).onlineSince).not.toBeNull();
    expect(response.body).not.toContain('SERVER STARTED');
  });
});
