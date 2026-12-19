import { describe, expect, it } from 'vitest';

import { makePlayers, makeServerState } from '@/test/msw';

import { snapshotFromApi, withStep } from './from-api';
import { formatUptime, statusSubtitle, timeSummary } from './format';

const T0 = '2026-12-08T12:00:00.000Z';
const T1 = '2026-12-08T12:00:30.000Z';

describe('snapshotFromApi', () => {
  it('takes the state of the server and leaves the unconnected parts as the sample', () => {
    const snapshot = snapshotFromApi({
      state: makeServerState({
        status: 'on',
        step: 'ready',
        onlineSince: '2026-12-08T10:00:00.000Z',
      }),
      players: makePlayers(['Bea']),
      previous: null,
    });

    expect(snapshot).toMatchObject({
      status: 'on',
      startedAt: '2026-12-08T10:00:00.000Z',
      startedApprox: false,
      gameVersion: 'build 1000001',
      pending: [],
      backup: { running: false, failure: null },
    });
    expect(snapshot.players).toEqual([{ name: 'Bea', joinedAt: T0 }]);
    expect(snapshot.metrics.cpu.cores).toBeGreaterThan(0);
  });

  it('leaves the players of the screen alone when the list is not read, and empties them when unknown', () => {
    const first = snapshotFromApi({
      state: makeServerState({ status: 'on' }),
      players: makePlayers(['Bea']),
      previous: null,
    });
    const again = snapshotFromApi({
      state: makeServerState({ status: 'on' }),
      players: null,
      previous: first,
    });
    const unknown = snapshotFromApi({
      state: makeServerState({ status: 'on' }),
      players: { certainty: 'unknown', reason: 'STALE', checkedAt: T0 },
      previous: first,
    });

    expect(again.players).toHaveLength(1);
    expect(unknown.players).toEqual([]);
  });

  it('times each step from the moment the step changed, and starts over at a new start', () => {
    const loading = snapshotFromApi({
      state: makeServerState({ status: 'starting', step: 'init', observedAt: T0 }),
      players: null,
      previous: null,
    });
    const next = snapshotFromApi({
      state: makeServerState({ status: 'starting', step: 'loadWorld', observedAt: T1 }),
      players: null,
      previous: loading,
    });
    const on = snapshotFromApi({
      state: makeServerState({ status: 'on', step: 'ready', observedAt: T1 }),
      players: null,
      previous: next,
    });

    expect(next.stepDurations).toEqual({ init: 30_000 });
    expect(withStep(next, 'loadWorld')).toBe(next);
    expect(on.stepDurations).toEqual({});
  });

  it('keeps the last state it knew as the last response while there is no contact', () => {
    const on = snapshotFromApi({
      state: makeServerState({ status: 'on', observedAt: T0 }),
      players: null,
      previous: null,
    });
    const offline = snapshotFromApi({
      state: makeServerState({ status: 'offline', controller: 'unreachable', observedAt: T1 }),
      players: null,
      previous: on,
    });

    expect(offline.lastResponseAt).toBe(T0);
  });
});

describe('the uptime of the real server', () => {
  const onSince = '2026-12-08T09:45:00.000Z';
  const state = (approx: boolean) =>
    snapshotFromApi({
      state: makeServerState({
        status: 'on',
        onlineSince: onSince,
        onlineSinceApprox: approx,
        observedAt: '2026-12-08T12:00:00.000Z',
      }),
      players: null,
      previous: null,
    });

  it('is written as "há 2 h 15 min" and, when approximate, "há cerca de 2 h 15 min"', () => {
    const exact = formatUptime(onSince, T0);

    expect(statusSubtitle(state(false), 'desktop')).toBe(`há ${exact}`);
    expect(statusSubtitle(state(true), 'desktop')).toBe(`há cerca de ${exact}`);
    expect(timeSummary(state(true))).toEqual({ label: 'Tempo ligado', value: `cerca de ${exact}` });
  });

  it('says only how long ago it stopped, because the state does not tell why', () => {
    const off = snapshotFromApi({
      state: makeServerState({ status: 'off', statusSince: '2026-12-08T11:00:00.000Z' }),
      players: null,
      previous: null,
    });

    expect(statusSubtitle(off, 'desktop')).not.toContain('·');
  });
});
