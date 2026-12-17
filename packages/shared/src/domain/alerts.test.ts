import { describe, expect, it } from 'vitest';
import { AlertsResponse } from '../api/alerts';
import { AlertsEvent, DzEvent } from '../events';
import { ALERT_KINDS, ALERT_SEVERITY_OF, Alert, AlertId } from './alerts';

const failed = {
  kind: 'backup.failed',
  id: 'run:2026-12-09T06:00:00.000Z',
  data: { at: '2026-12-09T06:00:00.000Z', reason: 'restic_failed', lastSuccessAt: null },
};
const running = { kind: 'backup.running', id: 'backup.running', data: { since: null } };
const pending = {
  kind: 'changes.pending',
  id: 'changes.pending',
  data: { count: 2, authors: [{ kind: 'user', id: 1, name: 'Ana' }, { kind: 'system' }] },
};
const gameUpdate = {
  kind: 'game.update_available',
  id: 'game.update_available',
  data: { branch: 'public', installedBuildId: '1000001', latestBuildId: '1000002' },
};
const unapplied = { kind: 'changes.unapplied', id: 'changes.unapplied', data: { count: 1 } };

describe('Alert', () => {
  it.each([failed, running, pending, unapplied, gameUpdate])('accepts $kind', (alert) => {
    expect(Alert.parse(alert)).toEqual(alert);
  });

  it.each([
    ['an unknown kind', { ...failed, kind: 'game.update' }],
    [
      'a game update with a field outside the contract',
      { ...gameUpdate, data: { ...gameUpdate.data, path: '/x' } },
    ],
    [
      'a game update without a build',
      { ...gameUpdate, data: { ...gameUpdate.data, latestBuildId: '' } },
    ],
    ['a field outside the contract', { ...running, data: { since: null, path: '/run' } }],
    ['a count of zero', { ...unapplied, data: { count: 0 } }],
    ['an id with spaces', { ...failed, id: 'run: today' }],
    ['an id that is too long', { ...failed, id: 'a'.repeat(101) }],
  ])('refuses %s', (_name, alert) => {
    expect(Alert.safeParse(alert).success).toBe(false);
  });

  it('has a severity for every kind, with the tones of the Banner', () => {
    expect(Object.keys(ALERT_SEVERITY_OF).sort()).toEqual([...ALERT_KINDS].sort());
    expect(ALERT_SEVERITY_OF).toEqual({
      'backup.failed': 'danger',
      'changes.unapplied': 'pending',
      'changes.pending': 'pending',
      'backup.running': 'neutral',
      'game.update_available': 'neutral',
    });
  });
});

describe('AlertId', () => {
  it('accepts the keys of an occurrence', () => {
    for (const id of ['run:2026-12-09T06:00:00.000Z', 'missed:2026-12-09', 'no_result']) {
      expect(AlertId.safeParse(id).success).toBe(true);
    }
  });

  it('refuses what is not a key', () => {
    for (const id of ['', '../x', 'a b', 'a/b']) expect(AlertId.safeParse(id).success).toBe(false);
  });
});

describe('the alerts answer and event', () => {
  it('accept the list, even empty, and refuse an unknown kind', () => {
    expect(AlertsResponse.parse({ alerts: [] })).toEqual({ alerts: [] });
    expect(AlertsResponse.parse({ alerts: [failed, running] }).alerts).toHaveLength(2);
    expect(AlertsResponse.safeParse({ alerts: [{ kind: 'x', id: 'x', data: {} }] }).success).toBe(
      false,
    );
  });

  it('is part of the stream', () => {
    const event = { type: 'alerts', data: { alerts: [pending] } };

    expect(AlertsEvent.parse(event)).toEqual(event);
    expect(DzEvent.parse(event)).toEqual(event);
  });
});
