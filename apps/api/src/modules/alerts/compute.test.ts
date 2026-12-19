import { type Author } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { type BackupStatus } from '../backup';
import { computeAlerts, type AlertInputs } from './compute';

const ana: Author = { kind: 'user', id: 1, name: 'Ana' };
const bia: Author = { kind: 'user', id: 2, name: 'Bia' };
const system: Author = { kind: 'system' };

const RUN_START = new Date('2026-12-09T06:00:00.000Z');
const LAST_OK = new Date('2026-12-08T06:05:00.000Z');

function status(overrides: Partial<BackupStatus>): BackupStatus {
  return {
    state: 'ok',
    reason: null,
    lastRun: null,
    lastSuccessAt: LAST_OK,
    occurrenceKey: null,
    ...overrides,
  };
}

const failedRun = status({
  state: 'failed',
  reason: 'restic_failed',
  lastRun: { startedAt: RUN_START, finishedAt: null, status: 'failure', reason: 'restic_failed' },
  occurrenceKey: `run:${RUN_START.toISOString()}`,
});

function inputs(overrides: Partial<AlertInputs> = {}): AlertInputs {
  return {
    backup: status({}),
    changes: { count: 0, authors: [] },
    externalStart: false,
    acks: new Set(),
    gameUpdate: null,
    ...overrides,
  };
}

describe('computeAlerts: the backup failure', () => {
  it('shows the failure with the date, the reason and the last success', () => {
    expect(computeAlerts(inputs({ backup: failedRun }))).toEqual([
      {
        kind: 'backup.failed',
        id: `run:${RUN_START.toISOString()}`,
        data: {
          at: RUN_START.toISOString(),
          reason: 'restic_failed',
          lastSuccessAt: LAST_OK.toISOString(),
        },
      },
    ]);
  });

  it('shows a window that went by without a backup, dated at the start of the window', () => {
    const missed = status({
      state: 'missed',
      reason: 'missed',
      occurrenceKey: 'missed:2026-12-09',
    });

    expect(computeAlerts(inputs({ backup: missed }))).toMatchObject([
      {
        kind: 'backup.failed',
        id: 'missed:2026-12-09',
        data: { at: '2026-12-09T06:00:00.000Z', reason: 'missed' },
      },
    ]);
  });

  it('shows a result file that cannot be read, dated at its modification', () => {
    const invalid = status({
      state: 'failed',
      reason: 'invalid_result',
      lastSuccessAt: null,
      occurrenceKey: 'invalid:2026-12-09T05:00:00.000Z',
    });

    expect(computeAlerts(inputs({ backup: invalid }))).toMatchObject([
      {
        id: 'invalid:2026-12-09T05:00:00.000Z',
        data: { at: '2026-12-09T05:00:00.000Z', reason: 'invalid_result', lastSuccessAt: null },
      },
    ]);
  });

  it('shows a missing result file with the reason no_result and no date', () => {
    const unknown = status({ state: 'unknown', lastSuccessAt: null });

    expect(computeAlerts(inputs({ backup: unknown }))).toEqual([
      {
        kind: 'backup.failed',
        id: 'no_result',
        data: { at: null, reason: 'no_result', lastSuccessAt: null },
      },
    ]);
  });

  it('hides a failure that was marked as seen', () => {
    const acks = new Set([`run:${RUN_START.toISOString()}`]);

    expect(computeAlerts(inputs({ backup: failedRun, acks }))).toEqual([]);
  });

  it('shows a new failure after the marked one, because its key is another', () => {
    const next = new Date('2026-12-10T06:00:00.000Z');
    const newFailure = status({
      state: 'failed',
      reason: 'db_copy_failed',
      lastRun: { startedAt: next, finishedAt: null, status: 'failure', reason: 'db_copy_failed' },
      occurrenceKey: `run:${next.toISOString()}`,
    });
    const acks = new Set([`run:${RUN_START.toISOString()}`]);

    expect(computeAlerts(inputs({ backup: newFailure, acks }))).toMatchObject([
      { kind: 'backup.failed', id: `run:${next.toISOString()}` },
    ]);
  });

  it('goes away on its own when a later backup ends well', () => {
    const ok = status({
      lastRun: { startedAt: RUN_START, finishedAt: LAST_OK, status: 'success', reason: null },
      occurrenceKey: `run:${RUN_START.toISOString()}`,
    });

    expect(computeAlerts(inputs({ backup: ok }))).toEqual([]);
  });
});

describe('computeAlerts: the backup running', () => {
  const running = status({
    state: 'running',
    lastRun: { startedAt: RUN_START, finishedAt: null, status: 'running', reason: null },
    occurrenceKey: `run:${RUN_START.toISOString()}`,
  });

  it('shows while it runs, and goes away when it ends', () => {
    expect(computeAlerts(inputs({ backup: running }))).toEqual([
      { kind: 'backup.running', id: 'backup.running', data: { since: RUN_START.toISOString() } },
    ]);
    expect(computeAlerts(inputs({ backup: status({}) }))).toEqual([]);
  });
});

describe('computeAlerts: the pending changes', () => {
  it('shows the count and the authors, once each', () => {
    const changes = { count: 3, authors: [ana, system, ana, bia] };

    expect(computeAlerts(inputs({ changes }))).toEqual([
      {
        kind: 'changes.pending',
        id: 'changes.pending',
        data: { count: 3, authors: [ana, system, bia] },
      },
    ]);
  });

  it('shows nothing when there are none (applied or discarded)', () => {
    expect(computeAlerts(inputs({ changes: { count: 0, authors: [] } }))).toEqual([]);
  });

  it('turns into the unapplied alert when the server was started outside the dashboard', () => {
    const changes = { count: 2, authors: [ana] };

    expect(computeAlerts(inputs({ changes, externalStart: true }))).toEqual([
      { kind: 'changes.unapplied', id: 'changes.unapplied', data: { count: 2 } },
    ]);
  });

  it('does not show the unapplied alert for a start outside the dashboard with nothing pending', () => {
    expect(computeAlerts(inputs({ externalStart: true }))).toEqual([]);
  });
});

describe('computeAlerts: the order and the failing sources', () => {
  it('puts the most severe first, then a fixed order', () => {
    const running = status({
      state: 'running',
      lastRun: { startedAt: RUN_START, finishedAt: null, status: 'running', reason: null },
    });
    const changes = { count: 1, authors: [ana] };

    expect(computeAlerts(inputs({ backup: running, changes })).map(({ kind }) => kind)).toEqual([
      'changes.pending',
      'backup.running',
    ]);
    expect(
      computeAlerts(inputs({ backup: failedRun, changes, externalStart: true })).map(
        ({ kind }) => kind,
      ),
    ).toEqual(['backup.failed', 'changes.unapplied']);
    expect(computeAlerts(inputs({ backup: failedRun, changes })).map(({ kind }) => kind)).toEqual([
      'backup.failed',
      'changes.pending',
    ]);
  });

  it('leaves out the alerts of a source that could not be read', () => {
    const changes = { count: 1, authors: [ana] };

    expect(computeAlerts(inputs({ backup: null, changes })).map(({ kind }) => kind)).toEqual([
      'changes.pending',
    ]);
    expect(
      computeAlerts(inputs({ backup: failedRun, changes: null })).map(({ kind }) => kind),
    ).toEqual(['backup.failed']);
  });
});

describe('computeAlerts: the new version of the game', () => {
  const update = {
    branch: 'example-branch',
    installedBuildId: '1000001',
    latestBuildId: '1000002',
  };

  it('shows the branch and both builds when they differ', () => {
    expect(computeAlerts(inputs({ gameUpdate: update }))).toEqual([
      { kind: 'game.update_available', id: 'game.update_available', data: update },
    ]);
  });

  it('shows nothing when the installed build is the latest one', () => {
    expect(
      computeAlerts(inputs({ gameUpdate: { ...update, installedBuildId: '1000002' } })),
    ).toEqual([]);
  });

  it('shows it when the branch went back to an earlier build: different, not greater', () => {
    const back = { ...update, installedBuildId: '1000009' };

    expect(computeAlerts(inputs({ gameUpdate: back })).map(({ kind }) => kind)).toEqual([
      'game.update_available',
    ]);
  });

  it('shows nothing when the source is not known', () => {
    expect(computeAlerts(inputs({ gameUpdate: null }))).toEqual([]);
  });

  it('comes after the other alerts', () => {
    const changes = { count: 1, authors: [ana] };

    expect(
      computeAlerts(inputs({ backup: failedRun, changes, gameUpdate: update })).map(
        ({ kind }) => kind,
      ),
    ).toEqual(['backup.failed', 'changes.pending', 'game.update_available']);
  });
});
