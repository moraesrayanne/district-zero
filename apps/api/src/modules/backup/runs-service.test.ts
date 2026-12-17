import { BackupsResponse } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { type HistoryRun } from './history-file';
import { type HistoryRead } from './history-reader';
import { type RequestOverview } from './request-service';
import { createBackupRunsService } from './runs-service';
import { type BackupStatus } from './status';

const NOW = new Date('2026-01-04T12:00:00Z');

const idle: BackupStatus = {
  state: 'unknown',
  reason: null,
  lastRun: null,
  lastSuccessAt: null,
  occurrenceKey: null,
};

const historyRun = (day: number, overrides: Partial<HistoryRun> = {}): HistoryRun => ({
  version: 1,
  status: 'success',
  startedAt: new Date(`2026-01-${String(day).padStart(2, '0')}T06:00:01Z`),
  finishedAt: new Date(`2026-01-${String(day).padStart(2, '0')}T06:04:00Z`),
  sizeBytes: 2_000_000_000,
  origin: 'scheduled',
  removed: false,
  ...overrides,
});

const NO_REQUEST: RequestOverview = { request: null, nextRequestAt: null, manualStartedAt: null };

function build(
  status: BackupStatus,
  history: HistoryRead,
  now = NOW,
  overview: RequestOverview = NO_REQUEST,
) {
  return createBackupRunsService({
    history: { read: () => Promise.resolve(history) },
    backup: { getStatus: () => Promise.resolve(status) },
    requests: { overview: () => Promise.resolve(overview) },
    clock: createFakeClock(now),
  });
}

const read = (...runs: HistoryRun[]): HistoryRead => ({ kind: 'read', runs, ignored: 0 });

describe('createBackupRunsService', () => {
  it('lists the history newest first, with what the script wrote', async () => {
    const failed = historyRun(3, {
      status: 'failure',
      reason: 'lock_timeout',
      sizeBytes: undefined,
    });
    const body = await build(idle, read(historyRun(4), failed, historyRun(2))).list();

    expect(BackupsResponse.parse(body)).toEqual(body);
    expect(body.historyAvailable).toBe(true);
    expect(body.serverNow).toBe(NOW.toISOString());
    expect(body.runs.map((run) => [run.startedAt, run.status, run.reason])).toEqual([
      ['2026-01-04T06:00:01.000Z', 'success', null],
      ['2026-01-03T06:00:01.000Z', 'failure', 'lock_timeout'],
      ['2026-01-02T06:00:01.000Z', 'success', null],
    ]);
    expect(body.runs[0]).toMatchObject({ sizeBytes: 2_000_000_000, origin: 'scheduled' });
    expect(body.runs[1]?.sizeBytes).toBeNull();
  });

  it('keeps the manual origin and the removed mark of the history', async () => {
    const body = await build(
      idle,
      read(historyRun(4, { origin: 'manual' }), historyRun(2, { removed: true })),
    ).list();

    expect(body.runs.map(({ origin, removed }) => [origin, removed])).toEqual([
      ['manual', false],
      ['scheduled', true],
    ]);
  });

  it('shows the last result when the script writes no history yet', async () => {
    const status: BackupStatus = {
      state: 'ok',
      reason: null,
      lastRun: {
        startedAt: new Date('2026-01-04T06:00:01Z'),
        finishedAt: new Date('2026-01-04T06:04:00Z'),
        status: 'success',
        reason: null,
      },
      lastSuccessAt: new Date('2026-01-04T06:04:00Z'),
      occurrenceKey: 'run:2026-01-04T06:00:01.000Z',
    };

    const body = await build(status, { kind: 'missing' }).list();

    expect(body.historyAvailable).toBe(false);
    expect(body.runs).toEqual([
      {
        startedAt: '2026-01-04T06:00:01.000Z',
        status: 'success',
        finishedAt: '2026-01-04T06:04:00.000Z',
        reason: null,
        sizeBytes: null,
        origin: 'scheduled',
        removed: false,
      },
    ]);
  });

  it('puts the run that is going on on top of the history', async () => {
    const status: BackupStatus = {
      state: 'running',
      reason: null,
      lastRun: {
        startedAt: new Date('2026-01-04T06:00:01Z'),
        finishedAt: null,
        status: 'running',
        reason: null,
      },
      lastSuccessAt: new Date('2026-01-03T06:04:00Z'),
      occurrenceKey: 'run:2026-01-04T06:00:01.000Z',
    };

    const body = await build(status, read(historyRun(3))).list();

    expect(body.runs.map(({ status: value }) => value)).toEqual(['running', 'success']);
    expect(body.runs[0]?.finishedAt).toBeNull();
  });

  it('does not repeat a run that both sources know, and the history wins', async () => {
    const status: BackupStatus = {
      state: 'ok',
      reason: null,
      lastRun: {
        startedAt: new Date('2026-01-04T06:00:01Z'),
        finishedAt: new Date('2026-01-04T06:04:00Z'),
        status: 'success',
        reason: null,
      },
      lastSuccessAt: new Date('2026-01-04T06:04:00Z'),
      occurrenceKey: 'run:2026-01-04T06:00:01.000Z',
    };

    const body = await build(status, read(historyRun(4, { origin: 'manual' }))).list();

    expect(body.runs).toHaveLength(1);
    expect(body.runs[0]).toMatchObject({ origin: 'manual', sizeBytes: 2_000_000_000 });
  });

  it('tells a run that was left running as a failure, like the alert does', async () => {
    const status: BackupStatus = {
      state: 'failed',
      reason: 'interrupted',
      lastRun: {
        startedAt: new Date('2026-01-04T06:00:01Z'),
        finishedAt: null,
        status: 'running',
        reason: 'interrupted',
      },
      lastSuccessAt: null,
      occurrenceKey: 'run:2026-01-04T06:00:01.000Z',
    };

    const body = await build(status, { kind: 'missing' }).list();

    expect(body.runs[0]).toMatchObject({ status: 'failure', reason: 'interrupted' });
  });

  it('adds a missed row for the last window, after the previous run', async () => {
    const status: BackupStatus = {
      state: 'missed',
      reason: 'missed',
      lastRun: {
        startedAt: new Date('2026-01-02T06:00:01Z'),
        finishedAt: new Date('2026-01-02T06:04:00Z'),
        status: 'success',
        reason: null,
      },
      lastSuccessAt: new Date('2026-01-02T06:04:00Z'),
      occurrenceKey: 'missed:2026-01-04',
    };

    const body = await build(status, read(historyRun(2))).list();

    expect(body.runs.map(({ startedAt, status: value }) => [startedAt, value])).toEqual([
      ['2026-01-04T06:00:00.000Z', 'missed'],
      ['2026-01-02T06:00:01.000Z', 'success'],
    ]);
    expect(body.runs[0]).toMatchObject({ finishedAt: null, reason: 'missed' });
  });

  it('keeps only the last 30 days', async () => {
    const old = historyRun(4, { startedAt: new Date('2025-12-04T05:59:59Z') });
    const edge = historyRun(4, { startedAt: new Date('2025-12-05T12:00:00Z') });

    const body = await build(idle, read(historyRun(4), edge, old)).list();

    expect(body.runs.map((run) => run.startedAt)).toEqual([
      '2026-01-04T06:00:01.000Z',
      '2025-12-05T12:00:00.000Z',
    ]);
  });

  it('answers at most 60 rows', async () => {
    const many = Array.from({ length: 100 }, (_, index) =>
      historyRun(4, { startedAt: new Date(NOW.getTime() - (index + 1) * 60_000) }),
    );

    const body = await build(idle, read(...many)).list();

    expect(body.runs).toHaveLength(60);
    expect(body.runs[0]?.startedAt).toBe(many[0]?.startedAt.toISOString());
  });

  it('answers an empty list, not an error, with no history and no result', async () => {
    const body = await build(idle, { kind: 'unreadable' }).list();

    expect(body).toEqual({
      runs: [],
      serverNow: NOW.toISOString(),
      historyAvailable: false,
      request: null,
      nextRequestAt: null,
    });
  });

  it('tells the request that waits and when the next one may be made', async () => {
    const requestedAt = '2026-01-04T11:55:00.000Z';
    const nextRequestAt = new Date('2026-01-04T12:55:00.000Z');
    const body = await build(idle, { kind: 'unreadable' }, NOW, {
      request: { requestedAt, expiresAt: '2026-01-04T12:05:00.000Z' },
      nextRequestAt,
      manualStartedAt: null,
    }).list();

    expect(body.request).toEqual({ requestedAt, expiresAt: '2026-01-04T12:05:00.000Z' });
    expect(body.nextRequestAt).toBe(nextRequestAt.toISOString());
  });

  it('calls the run of the result file manual when the request led to it', async () => {
    const startedAt = new Date('2026-01-04T11:58:00Z');
    const running: BackupStatus = {
      state: 'running',
      reason: null,
      lastRun: { startedAt, finishedAt: null, status: 'running', reason: null },
      lastSuccessAt: null,
      occurrenceKey: `run:${startedAt.toISOString()}`,
    };
    const manual = await build(running, { kind: 'unreadable' }, NOW, {
      ...NO_REQUEST,
      manualStartedAt: startedAt,
    }).list();
    const daily = await build(running, { kind: 'unreadable' }).list();

    expect(manual.runs[0]?.origin).toBe('manual');
    expect(daily.runs[0]?.origin).toBe('scheduled');
  });
});
