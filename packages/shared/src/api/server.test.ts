import { describe, expect, it } from 'vitest';
import { ServerState, StartFailureResponse } from './server';

const AT = '2026-12-08T12:00:00.000Z';

const valid = {
  status: 'on',
  statusSince: AT,
  step: 'ready',
  progress: null,
  operation: null,
  externalStart: false,
  incident: null,
  game: null,
  onlineSince: null,
  onlineSinceApprox: false,
  backup: { running: false, since: null },
  writes: { blocked: false },
  simulated: false,
  controller: 'ok',
  observedAt: AT,
};

describe('ServerState', () => {
  it('accepts a server that is on', () => {
    expect(ServerState.parse(valid)).toEqual(valid);
  });

  it('accepts an update with progress, an operation and a blocked write', () => {
    const state = {
      ...valid,
      status: 'updating',
      step: 'update',
      progress: { percent: 42.5 },
      operation: {
        id: 3,
        kind: 'restart',
        step: 'waiting_started',
        requestedBy: { kind: 'user', id: 1, name: 'Admin' },
        startedAt: AT,
      },
      incident: { kind: 'unexpected_restart', at: AT },
      backup: { running: true, since: AT },
      writes: { blocked: true, reasons: [{ dir: 'server', reason: 'NOT_WRITABLE' }] },
    };

    expect(ServerState.parse(state)).toEqual(state);
  });

  it.each([
    ['an unknown status', { ...valid, status: 'crashed' }],
    ['a percent above 100', { ...valid, progress: { percent: 100.5 } }],
    ['a step that does not exist', { ...valid, step: 'boot' }],
    ['a date with an offset', { ...valid, observedAt: '2026-12-08T12:00:00+02:00' }],
    ['blocked writes with no reason', { ...valid, writes: { blocked: true, reasons: [] } }],
    ['a field beyond the contract', { ...valid, lastLines: ['x'] }],
    ['an operation with an unknown kind', { ...valid, operation: { id: 1, kind: 'reboot' } }],
  ])('rejects %s', (_name, state) => {
    expect(ServerState.safeParse(state).success).toBe(false);
  });
});

describe('ServerState game and onlineSince', () => {
  const game = { buildId: '1000001', branch: 'example-branch', updatedAt: AT };

  it('accepts a known game and the moment the server became on', () => {
    const state = { ...valid, game, onlineSince: AT, onlineSinceApprox: true };

    expect(ServerState.parse(state)).toEqual(state);
  });

  it('accepts a game that follows no branch', () => {
    expect(ServerState.safeParse({ ...valid, game: { ...game, branch: null } }).success).toBe(true);
  });

  it.each([
    ['a game with another field', { ...game, lastOwner: '76561190000000001' }],
    ['a game with no build', { ...game, buildId: '' }],
    ['a game with a date that is not ISO', { ...game, updatedAt: 'yesterday' }],
  ])('rejects %s', (_name, bad) => {
    expect(ServerState.safeParse({ ...valid, game: bad }).success).toBe(false);
  });
});

describe('StartFailureResponse', () => {
  const failure = {
    reason: 'timeout',
    attemptStartedAt: AT,
    failedAt: AT,
    timeoutMinutes: 10,
    lines: ['a line'],
    truncated: false,
  };

  it('accepts no failure and a failure with its lines', () => {
    expect(StartFailureResponse.safeParse({ failure: null }).success).toBe(true);
    expect(StartFailureResponse.parse({ failure })).toEqual({ failure });
  });

  it('accepts an exit, which has no time limit', () => {
    const exited = { ...failure, reason: 'exited', timeoutMinutes: null };

    expect(StartFailureResponse.safeParse({ failure: exited }).success).toBe(true);
  });

  it.each([
    ['another reason', { ...failure, reason: 'crash' }],
    ['more than 100 lines', { ...failure, lines: Array.from({ length: 101 }, () => 'x') }],
    ['another field', { ...failure, password: 'x' }],
  ])('rejects %s', (_name, bad) => {
    expect(StartFailureResponse.safeParse({ failure: bad }).success).toBe(false);
  });
});
