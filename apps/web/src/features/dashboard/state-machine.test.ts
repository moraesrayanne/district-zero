import { describe, expect, it } from 'vitest';

import { createSampleSnapshot, samplePending, samplePlayers, sampleTime } from './mock/data';
import { canRun, canStart, reduce, type DashboardEvent } from './state-machine';
import type { DashboardSnapshot } from './types';

const T0 = '2026-12-05T20:41:00-03:00';
const at = (seconds: number) => new Date(new Date(T0).getTime() + seconds * 1000).toISOString();

const off = () =>
  createSampleSnapshot({
    status: 'off',
    step: 'ready',
    startedAt: null,
    stoppedAt: sampleTime(17, 40),
    players: [],
    autoShutdown: { enabled: true, minutes: 30, remainingMin: null, countdownStartedAt: null },
  });

const starting = () => reduce(off(), { type: 'START' }, T0);
const on = () => createSampleSnapshot();

function run(snapshot: DashboardSnapshot, ...events: DashboardEvent[]) {
  return events.reduce(
    (current, event, index) => reduce(current, event, at((index + 1) * 10)),
    snapshot,
  );
}

describe('the start sequence', () => {
  it('starts an off server at the first step', () => {
    const next = reduce(off(), { type: 'START' }, T0);

    expect(next).toMatchObject({ status: 'starting', step: 'init', stepStartedAt: T0, now: T0 });
    expect(next.stepDurations).toEqual({});
  });

  it('starts again after a failure and forgets it', () => {
    const failed = createSampleSnapshot({
      status: 'failed',
      failure: { at: T0, step: 'loadWorld' },
      recentLog: ['x'],
    });

    expect(reduce(failed, { type: 'START' }, T0)).toMatchObject({
      status: 'starting',
      step: 'init',
      failure: null,
    });
  });

  it('goes through update when there is a new version or mod', () => {
    const next = run(starting(), { type: 'UPDATE_NEEDED' });

    expect(next).toMatchObject({ status: 'updating', step: 'update' });
    expect(next.stepDurations.init).toBe(10_000);
  });

  it('skips the update when there is nothing new', () => {
    const next = run(starting(), { type: 'UPDATE_SKIPPED' });

    expect(next).toMatchObject({ status: 'starting', step: 'loadWorld' });
    expect(next.stepDurations).toEqual({ init: 10_000 });
  });

  it('goes from the update to loading the world', () => {
    const next = run(starting(), { type: 'UPDATE_NEEDED' }, { type: 'UPDATED' });

    expect(next).toMatchObject({ status: 'starting', step: 'loadWorld' });
    expect(next.stepDurations).toEqual({ init: 10_000, update: 10_000 });
  });

  it('turns on at ready: the pending changes are in effect and the countdown begins', () => {
    const next = run(starting(), { type: 'UPDATE_NEEDED' }, { type: 'UPDATED' }, { type: 'READY' });

    expect(next).toMatchObject({
      status: 'on',
      step: 'ready',
      pending: [],
      externalStart: false,
      stepStartedAt: null,
    });
    expect(next.startedAt).toBe(at(30));
    expect(next.stepDurations.loadWorld).toBe(10_000);
    expect(next.autoShutdown).toMatchObject({ remainingMin: 30, countdownStartedAt: at(30) });
  });

  it('does not start a countdown when the automatic shutdown is off', () => {
    const base = { ...off(), autoShutdown: { ...off().autoShutdown, enabled: false } };
    const next = run(
      reduce(base, { type: 'START' }, T0),
      { type: 'UPDATE_SKIPPED' },
      { type: 'READY' },
    );

    expect(next.status).toBe('on');
    expect(next.autoShutdown.remainingMin).toBeNull();
  });

  it.each<[string, () => DashboardSnapshot]>([
    ['starting', () => starting()],
    ['updating', () => run(starting(), { type: 'UPDATE_NEEDED' })],
  ])('fails from %s, keeping the step and the last 4 log lines', (_, make) => {
    const lines = ['1', '2', '3', '4', '5', '6'];
    const before = make();
    const next = reduce(before, { type: 'ERROR', logLines: lines }, at(99));

    expect(next).toMatchObject({
      status: 'failed',
      stepStartedAt: null,
      failure: { at: at(99), step: before.step },
      recentLog: ['3', '4', '5', '6'],
    });
  });

  it('does not fail a server that is on', () => {
    const snapshot = on();

    expect(reduce(snapshot, { type: 'ERROR', logLines: [] }, T0)).toBe(snapshot);
  });
});

describe('stopping', () => {
  it.each(['on', 'problem'] as const)('stops a server that is %s, by a person', (status) => {
    const next = reduce(createSampleSnapshot({ status }), { type: 'STOP' }, T0);

    expect(next).toMatchObject({ status: 'stopping', stopReason: 'manual' });
  });

  it('turns off when the game has stopped, forgetting the players and the countdown', () => {
    const stopping = reduce(on(), { type: 'STOP' }, T0);
    const next = reduce(stopping, { type: 'STOPPED' }, at(8));

    expect(next).toMatchObject({
      status: 'off',
      startedAt: null,
      stoppedAt: at(8),
      lastOnAt: at(8),
      players: [],
      unresponsiveSince: null,
    });
    expect(next.autoShutdown).toMatchObject({ remainingMin: null, countdownStartedAt: null });
  });

  it('keeps the pending changes when it turns off: they are saved for the next start', () => {
    const stopped = run(on(), { type: 'STOP' }, { type: 'STOPPED' });

    expect(stopped.pending).toHaveLength(1);
  });

  it('restarts without stopping in "Desligado"', () => {
    const next = run(on(), { type: 'RESTART' }, { type: 'STOPPED' });

    expect(next).toMatchObject({ status: 'starting', step: 'init', restarting: false });
  });

  it('shuts down by itself only when empty and with the setting on', () => {
    const empty = createSampleSnapshot({ players: [] });
    expect(reduce(empty, { type: 'IDLE_TIMEOUT' }, T0)).toMatchObject({
      status: 'stopping',
      stopReason: 'idle',
    });

    const busy = createSampleSnapshot({ players: samplePlayers(1) });
    expect(reduce(busy, { type: 'IDLE_TIMEOUT' }, T0)).toBe(busy);

    const disabled = createSampleSnapshot({
      players: [],
      autoShutdown: { enabled: false, minutes: 30, remainingMin: null, countdownStartedAt: null },
    });
    expect(reduce(disabled, { type: 'IDLE_TIMEOUT' }, T0)).toBe(disabled);
  });
});

describe('a server that stops answering', () => {
  it('becomes a problem and remembers since when', () => {
    expect(reduce(on(), { type: 'HEALTH_FAIL' }, T0)).toMatchObject({
      status: 'problem',
      unresponsiveSince: T0,
    });
  });

  it('can still be stopped or restarted', () => {
    const problem = reduce(on(), { type: 'HEALTH_FAIL' }, T0);

    expect(canRun(problem)).toBe(true);
    expect(reduce(problem, { type: 'STOP' }, T0).status).toBe('stopping');
    expect(reduce(problem, { type: 'RESTART' }, T0).restarting).toBe(true);
  });
});

describe('losing and regaining the connection', () => {
  it.each(['on', 'off', 'starting', 'problem'] as const)(
    'goes offline from %s and comes back to it',
    (status) => {
      const before = createSampleSnapshot({ status });
      const lost = reduce(before, { type: 'CONNECTION_LOST' }, T0);

      expect(lost).toMatchObject({ status: 'offline', resumeStatus: status, lastResponseAt: T0 });

      const back = reduce(lost, { type: 'CONNECTION_RESTORED' }, at(5));
      expect(back).toMatchObject({ status, resumeStatus: null });
    },
  );

  it('ignores a second loss and a restore that has nothing to restore', () => {
    const lost = reduce(on(), { type: 'CONNECTION_LOST' }, T0);

    expect(reduce(lost, { type: 'CONNECTION_LOST' }, at(5))).toBe(lost);
    const snapshot = on();
    expect(reduce(snapshot, { type: 'CONNECTION_RESTORED' }, T0)).toBe(snapshot);
  });

  it('offers no action while offline', () => {
    const lost = reduce(on(), { type: 'CONNECTION_LOST' }, T0);

    expect(canStart(lost)).toBe(false);
    expect(canRun(lost)).toBe(false);
  });
});

describe('a start from outside the panel', () => {
  it('shows it as on, with the notice only when there are pending changes', () => {
    expect(reduce(off(), { type: 'STARTED_OUTSIDE' }, T0)).toMatchObject({
      status: 'on',
      startedAt: T0,
      externalStart: true,
    });

    const nothing = createSampleSnapshot({ ...off(), pending: [] });
    expect(reduce(nothing, { type: 'STARTED_OUTSIDE' }, T0).externalStart).toBe(false);
  });

  it('keeps the original start time of a server that was already on', () => {
    const next = reduce(on(), { type: 'STARTED_OUTSIDE' }, T0);

    expect(next.startedAt).toBe(on().startedAt);
  });

  it('clears an earlier failure', () => {
    const failed = createSampleSnapshot({ status: 'failed', failure: { at: T0, step: 'init' } });

    expect(reduce(failed, { type: 'STARTED_OUTSIDE' }, T0).failure).toBeNull();
  });
});

describe('blocking by backup', () => {
  it('blocks start, restart and stop while a backup runs', () => {
    const running = { backup: { running: true, failure: null } };

    expect(canStart(createSampleSnapshot({ ...off(), ...running }))).toBe(false);
    expect(canRun(createSampleSnapshot(running))).toBe(false);
  });

  it('does not start while a backup runs', () => {
    const snapshot = createSampleSnapshot({ ...off(), backup: { running: true, failure: null } });

    expect(reduce(snapshot, { type: 'START' }, T0)).toBe(snapshot);
  });
});

describe('events that do not fit the state', () => {
  const ignored: [string, () => DashboardSnapshot, DashboardEvent][] = [
    ['START while on', on, { type: 'START' }],
    ['START while starting', starting, { type: 'START' }],
    ['STOP while off', off, { type: 'STOP' }],
    ['RESTART while off', off, { type: 'RESTART' }],
    ['READY before loading the world', starting, { type: 'READY' }],
    ['UPDATED while not updating', starting, { type: 'UPDATED' }],
    [
      'UPDATE_NEEDED after init',
      () => run(starting(), { type: 'UPDATE_SKIPPED' }),
      { type: 'UPDATE_NEEDED' },
    ],
    ['STOPPED while on', on, { type: 'STOPPED' }],
    ['HEALTH_FAIL while off', off, { type: 'HEALTH_FAIL' }],
    ['STARTED_OUTSIDE while starting', starting, { type: 'STARTED_OUTSIDE' }],
  ];

  it.each(ignored)('%s changes nothing', (_, make, event) => {
    const snapshot = make();

    expect(reduce(snapshot, event, at(50))).toBe(snapshot);
  });
});

describe('what each state allows', () => {
  it.each([
    ['off', true, false],
    ['failed', true, false],
    ['on', false, true],
    ['problem', false, true],
    ['starting', false, false],
    ['updating', false, false],
    ['stopping', false, false],
    ['offline', false, false],
  ] as const)('%s: start=%s, run=%s', (status, start, running) => {
    const snapshot = createSampleSnapshot({ status, pending: samplePending('none') });

    expect(canStart(snapshot)).toBe(start);
    expect(canRun(snapshot)).toBe(running);
  });
});
