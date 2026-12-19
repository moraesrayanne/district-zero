import {
  ServerState,
  type Author,
  type OperationKind,
  type SelfCheckResult,
  type ServerStatus,
  type StartStep,
} from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { readSampleLines } from '../../test-support/log-samples';
import { readLine, type LogMarker } from '../log-markers';
import {
  createInitialState,
  isRestartLoop,
  nextState,
  RECONCILE_AFTER_READS,
  RESTART_LOOP_LIMIT,
  STALLED_START_AFTER_READS,
  toPublic,
  type InternalState,
  type ObservedContainer,
  type ServerEvent,
} from '.';

// The transition table. One line per row, and each row is a test below:
//
// from                                    event                                  to
// off, container running, no operation   container.observed                    starting(init), externalStart
// off | failed | problem                  operation.started(start)               starting(init), incident cleared
// off                                     operation.step(controller_start)       starting(init)   restart, after the stop
// problem                                 operation.step(controller_start)       starting(init)   recover
// on | starting                           operation.started(stop | restart)      stopping
// on                                      operation.step(controller_stop)        stopping         recover
// on                                      operation.started(write)               on               a write does not move the status
// starting                                steam.update_started                   updating(update)
// starting                                workshop.download_started              updating(update)
// updating                                steam.update_finished                  starting(loadWorld)
// updating                                load.step                              starting(loadWorld)
// starting(init)                          load.step(loadWorld)                   starting(loadWorld)
// starting(loadWorld)                     load.step(init)                        starting(loadWorld)  never goes back
// starting | updating | failed            server.started                         on
// starting | updating                     start.timed_out                        failed
// starting | updating, start operation    container stopped                      failed
// starting | updating, start operation    container restarted                    failed
// on | starting | updating, no operation  container stopped                      problem(unexpected_stop)
// on, no operation                        container restarted                    starting(init), unexpected_restart
// problem | failed, no operation          container started again                starting(init), unexpected_restart
// stopping                                container stopped                      off
// stopping, stop or restart operation     container stopped and started again    starting(init), operation kept
// problem | failed | on, stop or restart  operation.started                      off, when the container is stopped
// stopping | off, no operation            container running, three readings      starting | on (approximate)
// on | starting | updating, no operation  container stopped, three readings      off
// starting | updating, start operation    container stopped, ten readings        failed
// on                                      controller.unreachable                 offline

const T0 = new Date('2026-12-08T12:00:00.000Z');
const T1 = new Date('2026-12-08T12:05:00.000Z');
const T2 = new Date('2026-12-08T12:10:00.000Z');

const RUNNING: ObservedContainer = {
  running: true,
  startedAt: '2026-12-08T10:00:00.000Z',
  restartCount: 0,
};
const STOPPED: ObservedContainer = { ...RUNNING, running: false };
const STARTED_AGAIN: ObservedContainer = { ...RUNNING, startedAt: '2026-12-08T11:00:00.000Z' };
const RESTARTED_BY_DOCKER: ObservedContainer = { ...RUNNING, restartCount: 1 };

const SYSTEM: Author = { kind: 'system' };
const USER: Author = { kind: 'user', id: 1, name: 'Admin' };

const DEFAULT_STEP: Partial<Record<ServerStatus, StartStep>> = {
  starting: 'init',
  updating: 'update',
  on: 'ready',
};

type Settled = Exclude<ServerStatus, 'offline'>;

function stateAt(status: Settled, patch: Partial<InternalState> = {}): InternalState {
  const container = status === 'off' || status === 'problem' ? STOPPED : RUNNING;
  return {
    ...createInitialState(T0, false),
    status,
    resume: status,
    controller: 'ok',
    step: DEFAULT_STEP[status] ?? null,
    container,
    ...patch,
  };
}

function operation(kind: OperationKind) {
  return { id: 1, kind, step: 'waiting_started', requestedBy: SYSTEM, startedAt: T0.toISOString() };
}

const observed = (container: ObservedContainer): ServerEvent => ({
  type: 'container.observed',
  exitCode: null,
  ...container,
});
const marker = (value: LogMarker): ServerEvent => ({ type: 'log.marker', marker: value });
const loadStep = (step: 'init' | 'loadWorld') => marker({ kind: 'load.step', step });
const started = (kind: OperationKind, step = 'before_start'): ServerEvent => ({
  type: 'operation.started',
  id: 1,
  kind,
  step,
  requestedBy: USER,
});
const step = (name: string): ServerEvent => ({ type: 'operation.step', step: name });
const SERVER_STARTED = marker({ kind: 'server.started' });
const UNEXPECTED_STOP = { kind: 'unexpected_stop', at: T0.toISOString() } as const;

interface Outcome {
  status: ServerStatus;
  step: StartStep | null;
  incident: 'unexpected_stop' | 'unexpected_restart' | null;
  externalStart: boolean;
}

function to(
  status: ServerStatus,
  stepName: StartStep | null,
  incident: Outcome['incident'] = null,
  externalStart = false,
): Outcome {
  return { status, step: stepName, incident, externalStart };
}

function outcomeOf(state: InternalState): Outcome {
  return {
    status: state.status,
    step: state.step,
    incident: state.incident?.kind ?? null,
    externalStart: state.externalStart,
  };
}

const TABLE: { name: string; from: InternalState; event: ServerEvent; to: Outcome }[] = [
  {
    name: 'off, container started with no operation -> starting, started outside',
    from: stateAt('off'),
    event: observed(STARTED_AGAIN),
    to: to('starting', 'init', null, true),
  },
  {
    name: 'off + start -> starting',
    from: stateAt('off'),
    event: started('start'),
    to: to('starting', 'init'),
  },
  {
    name: 'failed + start -> starting',
    from: stateAt('failed'),
    event: started('start'),
    to: to('starting', 'init'),
  },
  {
    name: 'problem + start -> starting, incident cleared',
    from: stateAt('problem', { incident: UNEXPECTED_STOP }),
    event: started('start'),
    to: to('starting', 'init'),
  },
  {
    name: 'off + controller_start step (restart, after the stop) -> starting',
    from: stateAt('off', { operation: operation('restart') }),
    event: step('controller_start'),
    to: to('starting', 'init'),
  },
  {
    name: 'problem + controller_start step (recover) -> starting',
    from: stateAt('problem', { operation: operation('recover') }),
    event: step('controller_start'),
    to: to('starting', 'init'),
  },
  {
    name: 'on + stop -> stopping',
    from: stateAt('on'),
    event: started('stop', 'controller_stop'),
    to: to('stopping', null),
  },
  {
    name: 'on + restart -> stopping',
    from: stateAt('on'),
    event: started('restart', 'controller_stop'),
    to: to('stopping', null),
  },
  {
    name: 'starting + stop -> stopping',
    from: stateAt('starting'),
    event: started('stop', 'controller_stop'),
    to: to('stopping', null),
  },
  {
    name: 'on + controller_stop step (recover) -> stopping',
    from: stateAt('on', { operation: operation('recover') }),
    event: step('controller_stop'),
    to: to('stopping', null),
  },
  {
    name: 'on + write -> on',
    from: stateAt('on'),
    event: started('write', 'rewrite_ini'),
    to: to('on', 'ready'),
  },
  {
    name: 'starting + steam.update_started -> updating',
    from: stateAt('starting'),
    event: marker({ kind: 'steam.update_started', target: 'game' }),
    to: to('updating', 'update'),
  },
  {
    name: 'starting + workshop.download_started -> updating',
    from: stateAt('starting'),
    event: marker({ kind: 'workshop.download_started', workshopId: '3641048285' }),
    to: to('updating', 'update'),
  },
  {
    name: 'updating + steam.update_finished -> starting(loadWorld)',
    from: stateAt('updating'),
    event: marker({ kind: 'steam.update_finished' }),
    to: to('starting', 'loadWorld'),
  },
  {
    name: 'updating + load.step -> starting(loadWorld)',
    from: stateAt('updating'),
    event: loadStep('init'),
    to: to('starting', 'loadWorld'),
  },
  {
    name: 'starting(init) + load.step(loadWorld) -> starting(loadWorld)',
    from: stateAt('starting'),
    event: loadStep('loadWorld'),
    to: to('starting', 'loadWorld'),
  },
  {
    name: 'starting(loadWorld) + load.step(init) -> stays at loadWorld',
    from: stateAt('starting', { step: 'loadWorld' }),
    event: loadStep('init'),
    to: to('starting', 'loadWorld'),
  },
  {
    name: 'starting + server.started -> on',
    from: stateAt('starting'),
    event: SERVER_STARTED,
    to: to('on', 'ready'),
  },
  {
    name: 'updating + server.started -> on',
    from: stateAt('updating'),
    event: SERVER_STARTED,
    to: to('on', 'ready'),
  },
  {
    name: 'failed + server.started (after the time limit) -> on',
    from: stateAt('failed'),
    event: SERVER_STARTED,
    to: to('on', 'ready'),
  },
  {
    name: 'starting + start.timed_out -> failed',
    from: stateAt('starting'),
    event: { type: 'start.timed_out' },
    to: to('failed', null),
  },
  {
    name: 'updating + start.timed_out -> failed',
    from: stateAt('updating'),
    event: { type: 'start.timed_out' },
    to: to('failed', null),
  },
  {
    name: 'starting + container stopped, start operation -> failed',
    from: stateAt('starting', { operation: operation('start') }),
    event: observed(STOPPED),
    to: to('failed', null),
  },
  {
    name: 'updating + container stopped, restart operation -> failed',
    from: stateAt('updating', { operation: operation('restart') }),
    event: observed(STOPPED),
    to: to('failed', null),
  },
  {
    name: 'starting + container restarted, start operation -> failed',
    from: stateAt('starting', { operation: operation('start') }),
    event: observed(RESTARTED_BY_DOCKER),
    to: to('failed', null),
  },
  {
    name: 'on + container stopped, no operation -> problem',
    from: stateAt('on'),
    event: observed(STOPPED),
    to: to('problem', null, 'unexpected_stop'),
  },
  {
    name: 'starting + container stopped, no operation -> problem',
    from: stateAt('starting'),
    event: observed(STOPPED),
    to: to('problem', null, 'unexpected_stop'),
  },
  {
    name: 'updating + container stopped, no operation -> problem',
    from: stateAt('updating'),
    event: observed(STOPPED),
    to: to('problem', null, 'unexpected_stop'),
  },
  {
    name: 'on + container restarted by Docker, no operation -> starting, unexpected restart',
    from: stateAt('on'),
    event: observed(RESTARTED_BY_DOCKER),
    to: to('starting', 'init', 'unexpected_restart'),
  },
  {
    name: 'problem + container started again, no operation -> starting, unexpected restart',
    from: stateAt('problem'),
    event: observed(STARTED_AGAIN),
    to: to('starting', 'init', 'unexpected_restart'),
  },
  {
    name: 'failed + container started again, no operation -> starting, unexpected restart',
    from: stateAt('failed', { container: STOPPED }),
    event: observed(STARTED_AGAIN),
    to: to('starting', 'init', 'unexpected_restart'),
  },
  {
    name: 'stopping + container stopped -> off',
    from: stateAt('stopping'),
    event: observed(STOPPED),
    to: to('off', null),
  },
  {
    name: 'on + controller.unreachable -> offline, keeps what it knew',
    from: stateAt('on'),
    event: { type: 'controller.unreachable' },
    to: to('offline', 'ready'),
  },
];

describe('nextState: the transition table', () => {
  it.each(TABLE)('$name', ({ from, event, to: expected }) => {
    const result = nextState(from, event, T1);

    expect(outcomeOf(result)).toEqual(expected);
    const since = result.status === from.status ? from.statusSince : T1.toISOString();
    expect(result.statusSince).toBe(since);
  });
});

function run(initial: InternalState, events: ServerEvent[]): InternalState[] {
  const trace: InternalState[] = [];
  let state = initial;
  for (const event of events) {
    state = nextState(state, event, T1);
    trace.push(state);
  }
  return trace;
}

function summary(state: InternalState): string {
  return `${state.status}:${state.step ?? '-'}:${state.progress?.percent ?? '-'}`;
}

describe('nextState: whole startups', () => {
  it('goes through an update and the load steps to on, with the progress growing', () => {
    const trace = run(createInitialState(T0, false), [
      observed(STOPPED),
      started('start'),
      step('controller_start'),
      observed(STARTED_AGAIN),
      marker({ kind: 'steam.update_started', target: 'game' }),
      marker({ kind: 'steam.progress', percent: 10 }),
      marker({ kind: 'steam.progress', percent: 55 }),
      marker({ kind: 'steam.update_finished' }),
      loadStep('init'),
      loadStep('loadWorld'),
      SERVER_STARTED,
      { type: 'operation.finished', ok: true },
    ]);

    expect(trace.map(summary)).toEqual([
      'off:-:-',
      'starting:init:-',
      'starting:init:-',
      'starting:init:-',
      'updating:update:-',
      'updating:update:10',
      'updating:update:55',
      'starting:loadWorld:-',
      'starting:loadWorld:-',
      'starting:loadWorld:-',
      'on:ready:-',
      'on:ready:-',
    ]);
    expect(trace.at(-1)?.operation).toBeNull();
    expect(trace.at(-1)?.externalStart).toBe(false);
  });

  it('follows a server started outside the dashboard through the real startup log', () => {
    const lines = readSampleLines('logs', 'startup.stdout.txt');
    const markers = lines.flatMap((line) => readLine(line, 'stdout') ?? []);

    const trace = run(createInitialState(T0, false), [observed(RUNNING), ...markers.map(marker)]);

    const path = trace.map(summary).filter((entry, index, all) => entry !== all[index - 1]);
    expect(path).toEqual(['starting:init:-', 'starting:loadWorld:-', 'on:ready:-']);
    expect(trace[0]?.externalStart).toBe(true);
    expect(trace.at(-1)?.externalStart).toBe(true);
  });

  it('clears the incident and the external start when the next power operation begins', () => {
    const restarted = nextState(stateAt('on'), observed(RESTARTED_BY_DOCKER), T1);
    const outside = nextState(stateAt('off'), observed(STARTED_AGAIN), T1);

    expect(restarted.incident?.kind).toBe('unexpected_restart');
    expect(nextState(restarted, started('stop'), T2).incident).toBeNull();
    expect(outside.externalStart).toBe(true);
    expect(nextState(outside, started('stop'), T2).externalStart).toBe(false);
  });

  it('turns a restart into stopping, off and starting again while the operation goes on', () => {
    const trace = run(stateAt('on'), [
      started('restart', 'controller_stop'),
      observed(STOPPED),
      step('controller_start'),
      observed(STARTED_AGAIN),
      SERVER_STARTED,
    ]);

    expect(trace.map((state) => state.status)).toEqual([
      'stopping',
      'off',
      'starting',
      'starting',
      'on',
    ]);
    expect(trace[1]?.operation?.kind).toBe('restart');
  });

  it('promotes a progress line to updating when the start of the update was missed', () => {
    const result = nextState(
      stateAt('starting'),
      marker({ kind: 'steam.progress', percent: 30 }),
      T1,
    );

    expect(summary(result)).toBe('updating:update:30');
  });

  it('goes back to loading after the downloads of a mod', () => {
    const trace = run(stateAt('starting'), [
      marker({ kind: 'workshop.download_started', workshopId: '3641048285' }),
      marker({ kind: 'workshop.download_finished', workshopId: '3641048285' }),
      loadStep('init'),
    ]);

    expect(trace.map(summary)).toEqual([
      'updating:update:-',
      'updating:update:-',
      'starting:loadWorld:-',
    ]);
  });
});

describe('nextState: what must not change anything', () => {
  it.each([
    ['server.started while off', stateAt('off'), SERVER_STARTED],
    ['an update while on', stateAt('on'), marker({ kind: 'steam.update_started', target: 'game' })],
    ['a load step while on', stateAt('on'), loadStep('loadWorld')],
    ['a mod loaded', stateAt('starting'), marker({ kind: 'mod.loaded', modId: 'damnlib' })],
    ['a SteamCMD error', stateAt('starting'), marker({ kind: 'steam.error', code: 'disk_write' })],
    ['the shutdown markers', stateAt('on'), marker({ kind: 'shutdown.saving' })],
    ['start.timed_out while on', stateAt('on'), { type: 'start.timed_out' } as const],
    ['an observation equal to the last one', stateAt('on'), observed(RUNNING)],
    ['a step with no operation', stateAt('on'), step('controller_stop')],
    [
      'an operation that finishes with none running',
      stateAt('on'),
      { type: 'operation.finished', ok: true } as const,
    ],
    [
      'the same progress twice',
      stateAt('updating', { progress: { percent: 5 } }),
      marker({ kind: 'steam.progress', percent: 5 }),
    ],
  ])('returns the same state for %s', (_name, from, event) => {
    expect(nextState(from, event, T1)).toBe(from);
  });

  it('never gives "problem" while an operation of the dashboard is running', () => {
    const result = nextState(
      stateAt('on', { operation: operation('write') }),
      observed(STOPPED),
      T1,
    );

    expect(result.status).toBe('off');
    expect(result.incident).toBeNull();
  });

  it('counts a restart count that went down as a restart, not as an error', () => {
    const from = stateAt('on', { container: { ...RUNNING, restartCount: 3 } });

    const result = nextState(from, observed({ ...RUNNING, startedAt: 'new', restartCount: 0 }), T1);

    expect(outcomeOf(result)).toEqual(to('starting', 'init', 'unexpected_restart'));
  });

  it('keeps the operation when the stop is only a step of a restart', () => {
    const from = stateAt('stopping', { operation: operation('restart') });

    expect(nextState(from, observed(STOPPED), T1).operation?.kind).toBe('restart');
  });
});

describe('nextState: a game that restarts in a loop', () => {
  // What Docker does with `restart: unless-stopped` when the game dies on every boot: a new run,
  // a restart count one higher, and the log never reaches SERVER STARTED.
  const run = (restartCount: number): ObservedContainer => ({
    running: true,
    startedAt: `2026-12-08T11:0${restartCount}:00.000Z`,
    restartCount,
  });
  const after = (state: InternalState, restartCount: number, at = T1) =>
    nextState(state, observed(run(restartCount)), at);

  it(`gives "failed" at the restart number ${RESTART_LOOP_LIMIT}, not before`, () => {
    let state = stateAt('starting', { container: run(0) });

    state = after(state, 1);
    expect(state.status).toBe('starting');
    state = after(state, 2);
    expect(state.status).toBe('starting');
    state = after(state, 3, T2);

    expect(state.status).toBe('failed');
    expect(state.statusSince).toBe(T2.toISOString());
    expect(state.incident).toBeNull();
    expect(isRestartLoop(state)).toBe(true);
    expect(state.restartStreak).toEqual({ count: 3, since: run(0).startedAt });
  });

  it('stays "failed" while the restarts go on, without starting over', () => {
    const failed = after(after(after(stateAt('starting', { container: run(0) }), 1), 2), 3, T1);

    const result = after(failed, 4, T2);

    expect(result.status).toBe('failed');
    expect(result.statusSince).toBe(T1.toISOString());
    expect(result.restartStreak.count).toBe(4);
  });

  it('counts the restarts through the moments when the container is seen stopped', () => {
    let state = stateAt('starting', { container: run(0) });

    state = nextState(state, observed({ ...run(0), running: false }), T1);
    state = after(state, 1);
    state = nextState(state, observed({ ...run(1), running: false }), T1);
    state = after(state, 2);
    state = after(state, 3);

    expect(isRestartLoop(state)).toBe(true);
  });

  it('counts the restarts that came between two readings', () => {
    const state = after(stateAt('starting', { container: run(0) }), 3);

    expect(isRestartLoop(state)).toBe(true);
  });

  it('also gives "failed" when the game was on and then never gets back', () => {
    let state = stateAt('on', { container: run(0) });

    for (const count of [1, 2, 3]) state = after(state, count);

    expect(isRestartLoop(state)).toBe(true);
  });

  it('forgets the restarts when the game reaches SERVER STARTED', () => {
    const restarted = after(after(stateAt('starting', { container: run(0) }), 1), 2);

    const result = nextState(restarted, SERVER_STARTED, T2);

    expect(result.status).toBe('on');
    expect(result.restartStreak.count).toBe(0);
    expect(after(result, 3).status).toBe('starting');
  });

  it('also leaves "failed" if SERVER STARTED finally comes', () => {
    const failed = after(stateAt('starting', { container: run(0) }), 3);

    const result = nextState(failed, SERVER_STARTED, T2);

    expect(result.status).toBe('on');
    expect(isRestartLoop(result)).toBe(false);
  });

  it('forgets the restarts when someone starts the container again', () => {
    const failed = after(stateAt('starting', { container: run(0) }), 3);

    const result = nextState(
      failed,
      observed({ running: true, startedAt: '2026-12-08T12:30:00.000Z', restartCount: 0 }),
      T2,
    );

    expect(result.status).toBe('starting');
    expect(result.restartStreak.count).toBe(0);
  });

  it('forgets the restarts when a power operation of the dashboard begins', () => {
    const failed = after(stateAt('starting', { container: run(0) }), 3);

    const result = nextState(failed, started('start'), T2);

    expect(result.status).toBe('starting');
    expect(result.restartStreak.count).toBe(0);
  });

  it('forgets the restarts when the container is stopped on purpose', () => {
    const stopping = stateAt('stopping', {
      container: run(2),
      restartStreak: { count: 2, since: run(0).startedAt },
    });

    const result = nextState(stopping, observed({ ...run(2), running: false }), T2);

    expect(result.status).toBe('off');
    expect(result.restartStreak.count).toBe(0);
  });

  it('keeps the restarts when the contact is lost and comes back', () => {
    const lost = nextState(
      after(stateAt('starting', { container: run(0) }), 1),
      {
        type: 'controller.unreachable',
      },
      T1,
    );

    const result = after(lost, 3, T2);

    expect(isRestartLoop(result)).toBe(true);
  });

  it('is not a loop when the status is "failed" for another reason', () => {
    const timedOut = nextState(
      stateAt('starting', { container: run(0) }),
      { type: 'start.timed_out' },
      T1,
    );

    expect(timedOut.status).toBe('failed');
    expect(isRestartLoop(timedOut)).toBe(false);
  });

  it('gives a state that still passes the ServerState schema, with nothing of the streak', () => {
    const failed = after(stateAt('starting', { container: run(0) }), 3);

    expect(toPublic(failed)).not.toHaveProperty('restartStreak');
    expect(ServerState.safeParse(toPublic(failed)).success).toBe(true);
  });
});

describe('nextState: operations that end badly', () => {
  it('gives "failed" when the start plan ends in error before the game ran', () => {
    const from = stateAt('starting', { operation: operation('start'), container: STOPPED });

    expect(nextState(from, { type: 'operation.finished', ok: false }, T1).status).toBe('failed');
  });

  it('gives "problem" when a stop failed and the container still runs', () => {
    const from = stateAt('stopping', { operation: operation('stop') });

    const result = nextState(from, { type: 'operation.finished', ok: false }, T1);

    expect(outcomeOf(result)).toEqual(to('problem', null));
    expect(result.operation).toBeNull();
  });

  it('gives "off" when a stop failed but the container is already stopped', () => {
    const from = stateAt('stopping', { operation: operation('stop'), container: STOPPED });

    expect(nextState(from, { type: 'operation.finished', ok: false }, T1).status).toBe('off');
  });

  it('only closes the operation when it ends well', () => {
    const from = stateAt('on', { operation: operation('write') });

    const result = nextState(from, { type: 'operation.finished', ok: true }, T1);

    expect(result.status).toBe('on');
    expect(result.operation).toBeNull();
  });
});

describe('nextState: contact with the controller', () => {
  it('starts as "offline", with no information', () => {
    const initial = createInitialState(T0, false);

    expect(initial.status).toBe('offline');
    expect(initial.controller).toBe('unreachable');
  });

  it('works out the first observation of a stopped container as "off"', () => {
    const result = nextState(createInitialState(T0, false), observed(STOPPED), T1);

    expect(result.status).toBe('off');
    expect(result.controller).toBe('ok');
    expect(result.statusSince).toBe(T1.toISOString());
  });

  it('comes back to the status it had when the contact returns and nothing changed', () => {
    const lost = nextState(stateAt('on'), { type: 'controller.unreachable' }, T1);

    const back = nextState(lost, observed(RUNNING), T2);

    expect(lost.controller).toBe('unreachable');
    expect(back.status).toBe('on');
    expect(back.controller).toBe('ok');
    expect(back.statusSince).toBe(T2.toISOString());
  });

  it('works out a container that stopped while there was no contact', () => {
    const lost = nextState(stateAt('on'), { type: 'controller.unreachable' }, T1);

    const back = nextState(lost, observed(STOPPED), T2);

    expect(outcomeOf(back)).toEqual(to('problem', null, 'unexpected_stop'));
  });

  it('ignores the log and the timer while there is no contact', () => {
    const lost = nextState(stateAt('starting'), { type: 'controller.unreachable' }, T1);

    expect(nextState(lost, SERVER_STARTED, T2)).toBe(lost);
    expect(nextState(lost, { type: 'start.timed_out' }, T2)).toBe(lost);
    expect(nextState(lost, { type: 'controller.unreachable' }, T2)).toBe(lost);
  });

  it('still records the operation while there is no contact, without moving the status', () => {
    const lost = nextState(stateAt('on'), { type: 'controller.unreachable' }, T1);

    const result = nextState(lost, started('stop'), T2);

    expect(result.status).toBe('offline');
    expect(result.operation?.kind).toBe('stop');
  });
});

describe('nextState: fields beside the status', () => {
  it('records the backup without touching the status', () => {
    const from = stateAt('on');
    const since = T0.toISOString();

    const running = nextState(from, { type: 'backup.changed', running: true, since }, T1);

    expect(running.backup).toEqual({ running: true, since });
    expect(running.status).toBe('on');
    expect(nextState(running, { type: 'backup.changed', running: true, since }, T2)).toBe(running);
    expect(
      nextState(running, { type: 'backup.changed', running: false, since }, T2).backup,
    ).toEqual({ running: false, since: null });
  });

  it('records the self-check result with the logical folder and the reason, and the real status', () => {
    const failed: SelfCheckResult = {
      ok: false,
      failures: [{ dir: 'server', reason: 'NOT_WRITABLE' }],
    };

    const blocked = nextState(stateAt('on'), { type: 'writes.checked', result: failed }, T1);
    const open = nextState(blocked, { type: 'writes.checked', result: { ok: true } }, T2);

    expect(blocked.writes).toEqual({
      blocked: true,
      reasons: [{ dir: 'server', reason: 'NOT_WRITABLE' }],
    });
    expect(blocked.status).toBe('on');
    expect(open.writes).toEqual({ blocked: false });
  });

  it('carries the simulation flag from the start', () => {
    expect(toPublic(createInitialState(T0, true)).simulated).toBe(true);
  });
});

describe('toPublic', () => {
  it('gives an object that passes the ServerState schema, with nothing the function remembers', () => {
    const state = nextState(
      stateAt('updating', { progress: { percent: 12.5 }, operation: operation('start') }),
      { type: 'backup.changed', running: true, since: T0.toISOString() },
      T1,
    );

    const publicState = toPublic(state);

    expect(ServerState.parse(publicState)).toEqual(publicState);
    expect(publicState).not.toHaveProperty('container');
    expect(publicState).not.toHaveProperty('resume');
  });

  it('passes the schema for the initial state too', () => {
    const publicState = toPublic(createInitialState(T0, false));

    expect(ServerState.safeParse(publicState).success).toBe(true);
  });
});

function readTimes(
  from: InternalState,
  container: ObservedContainer,
  times: number,
  at: Date = T1,
): InternalState {
  let state = from;
  for (let read = 0; read < times; read += 1) state = nextState(state, observed(container), at);
  return state;
}

describe('nextState: the container wins over a status that does not fit it', () => {
  const FRESH: ObservedContainer = { ...RUNNING, startedAt: '2026-12-08T12:04:00.000Z' };

  it('corrects "stopping" with no operation and a running container after a few readings', () => {
    const stuck = stateAt('stopping', { container: FRESH });

    const early = readTimes(stuck, FRESH, RECONCILE_AFTER_READS - 1);
    expect(early.status).toBe('stopping');

    const result = readTimes(early, FRESH, 1);
    expect(outcomeOf(result)).toEqual(to('starting', 'init'));
    expect(result.outsideChanges).toBe(1);
    expect(result.mismatchReads).toBe(0);
  });

  it('says on, approximately, when the container has been up for longer than a start takes', () => {
    const stuck = stateAt('stopping');

    const result = readTimes(stuck, RUNNING, RECONCILE_AFTER_READS);

    expect(result).toMatchObject({
      status: 'on',
      onlineSince: RUNNING.startedAt,
      onlineSinceApprox: true,
      outsideChanges: 1,
    });
  });

  it('gets out of "problem" after a stop that ran out of time, with the container still up', () => {
    const stuck = stateAt('problem', { container: RUNNING });

    expect(readTimes(stuck, RUNNING, RECONCILE_AFTER_READS - 1).status).toBe('problem');
    const result = readTimes(stuck, RUNNING, RECONCILE_AFTER_READS);

    expect(result).toMatchObject({ status: 'on', outsideChanges: 1, incident: null });
  });

  it('does not get out of "problem" while an operation runs', () => {
    const stuck = stateAt('problem', { container: RUNNING, operation: operation('stop') });

    expect(readTimes(stuck, RUNNING, 20).status).toBe('problem');
  });

  it('corrects "off" with the container running', () => {
    const stuck = stateAt('off', { container: FRESH });

    expect(readTimes(stuck, FRESH, RECONCILE_AFTER_READS).status).toBe('starting');
  });

  it.each(['on', 'starting', 'updating'] as const)(
    'corrects "%s" with the container stopped and nobody operating',
    (status) => {
      const stuck = stateAt(status, { container: STOPPED });

      expect(readTimes(stuck, STOPPED, RECONCILE_AFTER_READS - 1).status).toBe(status);
      const result = readTimes(stuck, STOPPED, RECONCILE_AFTER_READS);
      expect(result.status).toBe('off');
      expect(result.outsideChanges).toBe(1);
    },
  );

  it('starts counting again when the readings agree in between', () => {
    const stuck = stateAt('stopping', { container: FRESH });
    const twice = readTimes(stuck, FRESH, RECONCILE_AFTER_READS - 1);
    expect(twice.mismatchReads).toBe(RECONCILE_AFTER_READS - 1);

    const stopped = nextState(twice, observed({ ...FRESH, running: false }), T1);

    expect(stopped.status).toBe('off');
    expect(stopped.mismatchReads).toBe(0);
    expect(stopped.outsideChanges).toBe(0);
  });

  it('leaves alone what has its own limit while an operation of the dashboard runs', () => {
    const stopping = stateAt('stopping', { operation: operation('stop'), container: FRESH });
    const startingOn = stateAt('starting', {
      operation: { ...operation('start'), step: 'before_start' },
      container: STOPPED,
    });

    expect(readTimes(stopping, FRESH, 50).status).toBe('stopping');
    expect(readTimes(startingOn, STOPPED, 50).status).toBe('starting');
  });

  it('gives "failed" when the container never comes up after the controller was told to start it', () => {
    const stalled = stateAt('starting', {
      operation: operation('restart'),
      container: STOPPED,
    });

    const early = readTimes(stalled, STOPPED, STALLED_START_AFTER_READS - 1);
    expect(early.status).toBe('starting');
    const result = readTimes(early, STOPPED, 1);

    expect(result.status).toBe('failed');
    expect(result.outsideChanges).toBe(0);
  });

  it('never calls "problem" or "failed" a status that fits the container', () => {
    const problem = stateAt('problem', { incident: UNEXPECTED_STOP });
    const failed = stateAt('failed', { container: STOPPED });

    expect(readTimes(problem, STOPPED, 20).status).toBe('problem');
    expect(readTimes(failed, STOPPED, 20).status).toBe('failed');
    expect(readTimes(stateAt('on'), RUNNING, 20).outsideChanges).toBe(0);
  });
});

describe('nextState: a container changed outside during an operation', () => {
  it('takes a stop that ended with the container running again for a game that is loading', () => {
    const stopping = stateAt('stopping', { operation: operation('restart') });

    const result = nextState(stopping, observed(STARTED_AGAIN), T1);

    expect(outcomeOf(result)).toEqual(to('starting', 'init'));
    expect(result.operation).toMatchObject({ id: 1, kind: 'restart' });
  });

  it('does the same when the restart count moved and not the start time', () => {
    const stopping = stateAt('stopping', { operation: operation('stop') });

    expect(nextState(stopping, observed(RESTARTED_BY_DOCKER), T1).status).toBe('starting');
  });

  it('closes the operation without "failed" when the plan ended before it started the game', () => {
    const loading = stateAt('starting', {
      operation: { ...operation('restart'), step: 'waiting_stopped' },
    });

    const result = nextState(loading, { type: 'operation.finished', ok: false }, T1);

    expect(result.status).toBe('starting');
    expect(result.operation).toBeNull();
  });

  it.each(['problem', 'failed', 'on'] as const)(
    'goes to "off" when a stop or restart finds "%s" with the container already stopped',
    (status) => {
      const from = stateAt(status, { container: STOPPED });

      expect(nextState(from, started('stop', 'controller_stop'), T1).status).toBe('off');
      expect(nextState(from, started('restart', 'controller_stop'), T1).status).toBe('off');
    },
  );
});
