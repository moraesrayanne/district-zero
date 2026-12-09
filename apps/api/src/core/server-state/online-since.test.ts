import { describe, expect, it } from 'vitest';
import { createInitialState, nextState, toPublic, type InternalState } from '.';

const T0 = new Date('2026-12-08T12:00:00.000Z');
const LATER = new Date('2026-12-08T12:10:00.000Z');
const MARKER_AT = '2026-12-08T12:04:30.000Z';

function starting(): InternalState {
  return {
    ...createInitialState(T0, false),
    status: 'starting',
    step: 'loadWorld',
    controller: 'ok',
    container: { running: true, startedAt: T0.toISOString(), restartCount: 0 },
    resume: 'starting',
  };
}

const started = { type: 'log.marker', marker: { kind: 'server.started' } } as const;

describe('onlineSince', () => {
  it('is the instant of the SERVER STARTED line when the line says it', () => {
    const state = nextState(starting(), { ...started, at: MARKER_AT }, LATER);

    expect(toPublic(state)).toMatchObject({ status: 'on', onlineSince: MARKER_AT });
  });

  it('is the moment it was seen when the line brings no instant', () => {
    expect(toPublic(nextState(starting(), started, LATER)).onlineSince).toBe(LATER.toISOString());
  });

  it('keeps the first instant when the same line comes again while it is on', () => {
    const on = nextState(starting(), { ...started, at: MARKER_AT }, LATER);

    const again = nextState(
      on,
      { ...started, at: '2026-12-08T12:20:00.000Z' },
      new Date('2026-12-08T12:20:00.000Z'),
    );

    expect(toPublic(again)).toMatchObject({ status: 'on', onlineSince: MARKER_AT });
  });

  it('is null in any other status', () => {
    expect(toPublic(starting()).onlineSince).toBeNull();
    const on = nextState(starting(), { ...started, at: MARKER_AT }, LATER);
    const stopping = nextState(
      on,
      {
        type: 'operation.started',
        id: 1,
        kind: 'stop',
        step: 'controller_stop',
        requestedBy: { kind: 'system' },
      },
      LATER,
    );

    expect(toPublic(stopping)).toMatchObject({ status: 'stopping', onlineSince: null });
  });

  it('survives a lost contact and comes back with the same moment', () => {
    const on = nextState(starting(), { ...started, at: MARKER_AT }, LATER);

    const offline = nextState(on, { type: 'controller.unreachable' }, LATER);
    expect(toPublic(offline)).toMatchObject({ status: 'offline', onlineSince: null });

    const back = nextState(
      offline,
      {
        type: 'container.observed',
        running: true,
        startedAt: T0.toISOString(),
        restartCount: 0,
        exitCode: 0,
      },
      new Date(LATER.getTime() + 10_000),
    );
    expect(toPublic(back)).toMatchObject({ status: 'on', onlineSince: MARKER_AT });
  });
});

describe('game.changed', () => {
  const game = { buildId: '1', branch: null, updatedAt: '2026-12-05T20:00:00.000Z' };

  it('puts the version in the state, and the same version again changes nothing', () => {
    const state = nextState(createInitialState(T0, false), { type: 'game.changed', game }, LATER);

    expect(toPublic(state).game).toEqual(game);
    expect(nextState(state, { type: 'game.changed', game: { ...game } }, LATER)).toBe(state);
  });
});
