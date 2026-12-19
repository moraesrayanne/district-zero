import { SERVER_STATUSES, type ServerStatus } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { checkPrecondition, checkRecoverPrecondition, type PowerKind } from './preconditions';

type Case = [kind: PowerKind, status: ServerStatus, containerRunning: boolean, allowed: boolean];

const CASES: Case[] = [
  ['start', 'off', false, true],
  ['start', 'failed', false, true],
  ['start', 'problem', false, true],
  ['start', 'problem', true, false],
  ['start', 'on', true, false],
  ['start', 'starting', true, false],
  ['start', 'updating', true, false],
  ['start', 'stopping', true, false],
  ['stop', 'on', true, true],
  ['stop', 'starting', true, true],
  ['stop', 'updating', true, true],
  ['stop', 'failed', true, true],
  ['stop', 'problem', true, true],
  ['stop', 'failed', false, false],
  ['stop', 'problem', false, false],
  ['stop', 'off', false, false],
  ['stop', 'stopping', true, false],
  ['restart', 'on', true, true],
  ['restart', 'on', false, false],
  ['restart', 'starting', true, false],
  ['restart', 'updating', true, false],
  ['restart', 'failed', true, false],
  ['restart', 'problem', true, false],
  ['restart', 'off', false, false],
];

describe('checkPrecondition', () => {
  it.each(CASES)(
    '%s while %s with the container running=%s allows: %s',
    (kind, status, running, allowed) => {
      const result = checkPrecondition(kind, status, running);

      expect(result.ok).toBe(allowed);
      if (!result.ok) expect(result).toEqual({ ok: false, code: 'INVALID_SERVER_STATE', status });
    },
  );

  it.each(['start', 'stop', 'restart'] as const)(
    'refuses %s with no contact with the server, whatever the container says',
    (kind) => {
      for (const running of [true, false]) {
        expect(checkPrecondition(kind, 'offline', running)).toEqual({
          ok: false,
          code: 'CONTROLLER_UNAVAILABLE',
          status: 'offline',
        });
      }
    },
  );

  it('has a rule for every status', () => {
    for (const status of SERVER_STATUSES) {
      for (const kind of ['start', 'stop', 'restart'] as const) {
        expect(() => checkPrecondition(kind, status, true)).not.toThrow();
      }
    }
  });
});

describe('checkRecoverPrecondition', () => {
  it('allows undoing only after a start that did not work', () => {
    expect(checkRecoverPrecondition('failed')).toEqual({ ok: true });
  });

  it.each(SERVER_STATUSES.filter((status) => status !== 'failed' && status !== 'offline'))(
    'refuses it while the server is %s',
    (status) => {
      expect(checkRecoverPrecondition(status)).toEqual({
        ok: false,
        code: 'INVALID_SERVER_STATE',
        status,
      });
    },
  );

  it('says there is no contact when it is offline', () => {
    expect(checkRecoverPrecondition('offline')).toEqual({
      ok: false,
      code: 'CONTROLLER_UNAVAILABLE',
      status: 'offline',
    });
  });
});
