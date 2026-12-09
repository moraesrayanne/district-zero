import { describe, expect, it } from 'vitest';
import { createInitialState, type InternalState } from '../../core/server-state';
import { gameRunOf } from './game-run';

const STARTED = '2026-12-08T02:08:00.000Z';
const NOW = new Date('2026-12-08T03:00:00.000Z');

function state(patch: Partial<InternalState>): InternalState {
  return {
    ...createInitialState(NOW, false),
    controller: 'ok',
    container: { running: true, startedAt: STARTED, restartCount: 0 },
    ...patch,
  };
}

const ON = { status: 'on', step: 'ready', onlineSince: '2026-12-08T02:12:00.000Z' } as const;

describe('gameRunOf', () => {
  it('is ready when it is on and the SERVER STARTED line is of this run', () => {
    expect(gameRunOf(state(ON))).toMatchObject({ kind: 'running', loading: false, ready: true });
  });

  it('is not ready while the game loads', () => {
    expect(gameRunOf(state({ status: 'starting', step: 'loadWorld' }))).toMatchObject({
      loading: true,
      ready: false,
    });
  });

  it('is not ready when the moment was only worked out from the start of the container', () => {
    expect(
      gameRunOf(state({ ...ON, onlineSince: STARTED, onlineSinceApprox: true })),
    ).toMatchObject({ kind: 'running', ready: false });
  });

  it('is not ready when there is no moment of the marker', () => {
    expect(gameRunOf(state({ ...ON, onlineSince: null }))).toMatchObject({ ready: false });
  });

  it('is not ready when the marker is of a run that already ended', () => {
    expect(gameRunOf(state({ ...ON, onlineSince: '2026-12-08T01:00:00.000Z' }))).toMatchObject({
      ready: false,
    });
  });

  it('is not ready while the server has a problem', () => {
    expect(gameRunOf(state({ ...ON, status: 'problem' }))).toMatchObject({ ready: false });
  });

  it('tells a stopped container and an unknown one apart', () => {
    const stopped = { running: false, startedAt: null, restartCount: 0 };
    expect(gameRunOf(state({ status: 'off', container: stopped }))).toEqual({ kind: 'stopped' });
    expect(gameRunOf(state({ status: 'offline' }))).toEqual({ kind: 'unknown' });
    expect(gameRunOf(state({ container: null }))).toEqual({ kind: 'unknown' });
  });
});
