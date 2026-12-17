import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createFakeClock } from '../../platform/clock';
import { MIN_INTERVAL_KEY } from './constants';
import { type BackupTrigger, type RequestSettings } from './ports';
import { createBackupRequestService, type BackupRequestService } from './request-service';
import { type BackupStatus, type LastRun } from './status';

const NOW = new Date('2026-03-04T05:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ANA = { id: 7, ip: '203.0.113.9' };

const idle: BackupStatus = {
  state: 'unknown',
  reason: null,
  lastRun: null,
  lastSuccessAt: null,
  occurrenceKey: null,
};

const statusOf = (run: LastRun, extra: Partial<BackupStatus> = {}): BackupStatus => ({
  state: run.status === 'running' ? 'running' : run.status === 'success' ? 'ok' : 'failed',
  reason: run.reason,
  lastRun: run,
  lastSuccessAt: null,
  occurrenceKey: `run:${run.startedAt.toISOString()}`,
  ...extra,
});

const clock = createFakeClock(NOW);
let rows: Map<string, string>;
let status: BackupStatus;
let serverStatus: string;
let operation: unknown;
let pendingFile: Date | null;
let writable: boolean;
let requestFails: boolean;
let service: BackupRequestService;
const trigger = {
  request: vi.fn<BackupTrigger['request']>(),
  pending: vi.fn<BackupTrigger['pending']>(),
  cancelStale: vi.fn<BackupTrigger['cancelStale']>(),
};
const activity = { record: vi.fn().mockResolvedValue(undefined) };
const backup = {
  getStatus: vi.fn(() => Promise.resolve(status)),
  refresh: vi.fn(() => Promise.resolve()),
  onChange: vi.fn(() => () => undefined),
};
const logger = { warn: vi.fn(), error: vi.fn() };

// The write of a row waits a turn, so two calls at the same time really overlap.
const settings: RequestSettings = {
  read: (key) => Promise.resolve(rows.get(key) ?? null),
  change: (key, decide) =>
    Promise.resolve().then(() => {
      const previous = rows.get(key) ?? null;
      const next = decide(previous);
      if (next === null) return { previous, current: previous };
      rows.set(key, next);
      return { previous, current: next };
    }),
};

beforeEach(() => {
  clock.set(NOW);
  rows = new Map();
  status = idle;
  serverStatus = 'off';
  operation = null;
  pendingFile = null;
  writable = true;
  requestFails = false;
  vi.clearAllMocks();
  trigger.request.mockImplementation(() => {
    if (requestFails) return Promise.reject(new AppError('FILE_WRITE_FAILED', 'nope'));
    pendingFile = clock.now();
    return Promise.resolve();
  });
  trigger.pending.mockImplementation(() => Promise.resolve(pendingFile));
  trigger.cancelStale.mockImplementation(() => {
    pendingFile = null;
    return Promise.resolve();
  });
  service = createBackupRequestService({
    trigger,
    settings,
    backup,
    supervisor: { state: () => ({ status: serverStatus }) },
    executor: { currentOperation: () => operation },
    writeGuard: {
      assertWritable: () => {
        if (!writable) throw new AppError('WRITES_BLOCKED', 'blocked');
      },
    },
    activity,
    clock,
    logger,
  });
});

const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof AppError ? error.code : 'OTHER';
  }
  return 'NONE';
};

const run = (startedAt: Date, extra: Partial<LastRun> = {}): LastRun => ({
  startedAt,
  finishedAt: null,
  status: 'running',
  reason: null,
  ...extra,
});

describe('request', () => {
  it('accepts the request with the server off and records who asked', async () => {
    const answer = await service.request(ANA);

    expect(answer).toEqual({ requestedAt: NOW.toISOString(), state: 'requested' });
    expect(trigger.request).toHaveBeenCalledTimes(1);
    expect(activity.record).toHaveBeenCalledWith({
      actor: 7,
      action: 'backup.requested',
      details: {},
      ip: '203.0.113.9',
    });
    expect(backup.refresh).toHaveBeenCalled();
    expect(await service.hasPending()).toBe(true);
  });

  it.each([
    ['writes are blocked', () => (writable = false), 'WRITES_BLOCKED'],
    ['another operation runs', () => (operation = { id: 1 }), 'SERVER_BUSY'],
    [
      'a backup runs',
      () => (status = statusOf(run(new Date(NOW.getTime() - 60_000)))),
      'BACKUP_RUNNING',
    ],
    ['a request file waits', () => (pendingFile = NOW), 'BACKUP_ALREADY_REQUESTED'],
    ['the server is on', () => (serverStatus = 'on'), 'INVALID_SERVER_STATE'],
    ['the server is starting', () => (serverStatus = 'starting'), 'INVALID_SERVER_STATE'],
  ])('leaves nothing behind when %s', async (_, arrange, expected) => {
    arrange();

    expect(await code(service.request(ANA))).toBe(expected);

    expect(trigger.request).not.toHaveBeenCalled();
    expect(activity.record).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it('refuses a second request before the minimum interval and says when it may be made', async () => {
    await service.request(ANA);
    pendingFile = null;
    status = statusOf(
      run(new Date(NOW.getTime() + 5_000), {
        status: 'success',
        finishedAt: new Date(NOW.getTime() + 200_000),
      }),
    );
    await service.refresh();
    status = idle;
    clock.set(new Date(NOW.getTime() + 30 * MINUTE));

    const error = await service.request(ANA).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('BACKUP_TOO_SOON');
    expect((error as AppError).details).toEqual({
      availableAt: new Date(NOW.getTime() + HOUR).toISOString(),
    });
  });

  it('accepts another request once the interval ended', async () => {
    await service.request(ANA);
    status = statusOf(
      run(new Date(NOW.getTime() + 5_000), {
        status: 'success',
        finishedAt: new Date(NOW.getTime() + 200_000),
      }),
    );
    await service.refresh();
    clock.set(new Date(NOW.getTime() + HOUR + 1));
    status = idle;
    pendingFile = null;

    expect(await code(service.request(ANA))).toBe('NONE');
  });

  it('reads the interval from the settings table', async () => {
    rows.set(MIN_INTERVAL_KEY, '5');
    await service.request(ANA);
    pendingFile = null;
    rows.set(
      'backup.lastRequest',
      JSON.stringify({ requestedAt: NOW.toISOString(), by: 7, state: 'closed' }),
    );

    clock.set(new Date(NOW.getTime() + 6 * MINUTE));

    expect(await code(service.request(ANA))).toBe('NONE');
  });

  it('falls back to one hour when the stored interval is not a number', async () => {
    rows.set(MIN_INTERVAL_KEY, '"abc"');
    rows.set(
      'backup.lastRequest',
      JSON.stringify({ requestedAt: NOW.toISOString(), by: 7, state: 'closed' }),
    );
    clock.set(new Date(NOW.getTime() + 30 * MINUTE));

    expect(await code(service.request(ANA))).toBe('BACKUP_TOO_SOON');
  });

  it('lets only one of two requests at the same time through', async () => {
    const results = await Promise.all([code(service.request(ANA)), code(service.request(ANA))]);

    expect(results.sort()).toEqual(['BACKUP_ALREADY_REQUESTED', 'NONE']);
    expect(trigger.request).toHaveBeenCalledTimes(1);
    expect(activity.record).toHaveBeenCalledTimes(1);
  });

  it('does not count a request that could not be left for the server', async () => {
    requestFails = true;

    expect(await code(service.request(ANA))).toBe('FILE_WRITE_FAILED');
    expect(activity.record).not.toHaveBeenCalled();
    expect(await service.hasPending()).toBe(false);

    requestFails = false;
    expect(await code(service.request(ANA))).toBe('NONE');
  });

  it('does not record the IP when there is none', async () => {
    await service.request({ id: 7 });

    expect(activity.record.mock.calls[0]?.[0]).not.toHaveProperty('ip');
  });
});

describe('following the request', () => {
  const startedAt = new Date(NOW.getTime() + 20_000);

  beforeEach(async () => {
    await service.request(ANA);
    pendingFile = null;
    activity.record.mockClear();
  });

  it('keeps it pending while no run started after it', async () => {
    status = statusOf(
      run(new Date(NOW.getTime() - 2 * HOUR), {
        status: 'success',
        finishedAt: new Date(NOW.getTime() - 2 * HOUR + 200_000),
      }),
    );
    clock.set(new Date(NOW.getTime() + 2 * MINUTE));

    await service.refresh();

    expect(await service.hasPending()).toBe(true);
    expect(activity.record).not.toHaveBeenCalled();
  });

  it('stops being pending when the run starts, and tells the result with the same author', async () => {
    status = statusOf(run(startedAt));
    await service.refresh();

    expect(await service.hasPending()).toBe(false);
    expect((await service.overview()).manualStartedAt).toEqual(startedAt);
    expect(activity.record).not.toHaveBeenCalled();

    status = statusOf(
      run(startedAt, { status: 'success', finishedAt: new Date(NOW.getTime() + 200_000) }),
    );
    await service.refresh();
    await service.refresh();

    expect(activity.record).toHaveBeenCalledTimes(1);
    expect(activity.record).toHaveBeenCalledWith({
      actor: 7,
      action: 'backup.request_succeeded',
      details: { startedAt: startedAt.toISOString() },
    });
  });

  it('counts a run that started in the same second as the request', async () => {
    status = statusOf(run(new Date(Math.floor(NOW.getTime() / 1000) * 1000)));

    await service.refresh();

    expect(await service.hasPending()).toBe(false);
  });

  it('tells the failure with the reason', async () => {
    status = statusOf(
      run(startedAt, {
        status: 'failure',
        reason: 'restic_failed',
        finishedAt: new Date(NOW.getTime() + 60_000),
      }),
    );

    await service.refresh();

    expect(activity.record).toHaveBeenCalledWith({
      actor: 7,
      action: 'backup.request_failed',
      details: { reason: 'restic_failed', startedAt: startedAt.toISOString() },
    });
  });

  it('tells an interrupted run as a failure', async () => {
    status = statusOf(run(startedAt), { state: 'failed', reason: 'interrupted' });

    await service.refresh();

    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'backup.request_failed' }),
    );
  });

  it('says nothing when a newer run replaced the one of the request unseen', async () => {
    status = statusOf(run(startedAt));
    await service.refresh();
    status = statusOf(
      run(new Date(NOW.getTime() + 3 * HOUR), {
        status: 'success',
        finishedAt: new Date(NOW.getTime() + 3 * HOUR + 200_000),
      }),
    );

    await service.refresh();

    expect(activity.record).not.toHaveBeenCalled();
  });

  it('gives up on a request nobody picked up, frees the server and does not count it', async () => {
    clock.set(new Date(NOW.getTime() + 12 * MINUTE));

    await service.refresh();

    expect(trigger.cancelStale).toHaveBeenCalled();
    expect(activity.record).toHaveBeenCalledWith({
      actor: 'system',
      action: 'backup.request_expired',
      details: { requestedAt: NOW.toISOString(), requestedBy: 7 },
    });
    expect(await service.hasPending()).toBe(false);
    expect((await service.overview()).nextRequestAt).toBeNull();
    expect(await code(service.request(ANA))).toBe('NONE');
  });

  it('does not expire it before the time', async () => {
    clock.set(new Date(NOW.getTime() + 9 * MINUTE));

    await service.refresh();

    expect(trigger.cancelStale).not.toHaveBeenCalled();
    expect(await service.hasPending()).toBe(true);
  });

  it('survives a restart: the state comes from the table, not from the memory', async () => {
    const again = createBackupRequestService({
      trigger,
      settings,
      backup,
      supervisor: { state: () => ({ status: serverStatus }) },
      executor: { currentOperation: () => operation },
      writeGuard: { assertWritable: () => undefined },
      activity,
      clock,
      logger,
    });
    status = statusOf(run(startedAt, { status: 'success', finishedAt: startedAt }));

    await again.refresh();

    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({ actor: 7, action: 'backup.request_succeeded' }),
    );
  });

  it('logs and goes on when it cannot follow the request', async () => {
    backup.getStatus.mockRejectedValueOnce(new Error('disk'));

    await service.refresh();

    expect(logger.error).toHaveBeenCalled();
  });
});

describe('overview', () => {
  it('shows the pending request and when the interval ends', async () => {
    await service.request(ANA);

    expect(await service.overview()).toEqual({
      request: {
        requestedAt: NOW.toISOString(),
        expiresAt: new Date(NOW.getTime() + 10 * MINUTE).toISOString(),
      },
      nextRequestAt: new Date(NOW.getTime() + HOUR),
      manualStartedAt: null,
    });
  });

  it('is empty before any request', async () => {
    expect(await service.overview()).toEqual({
      request: null,
      nextRequestAt: null,
      manualStartedAt: null,
    });
  });

  it('ignores a row that is not a request', async () => {
    rows.set('backup.lastRequest', 'not json');

    expect((await service.overview()).request).toBeNull();
    expect(await code(service.request(ANA))).toBe('NONE');
  });
});

describe('start and stop', () => {
  it('follows the request at every change of the backup and on a timer, until it stops', async () => {
    const repeat = vi.fn(() => vi.fn());
    const off = vi.fn();
    backup.onChange.mockReturnValueOnce(off);
    const timed = createBackupRequestService({
      trigger,
      settings,
      backup,
      supervisor: { state: () => ({ status: serverStatus }) },
      executor: { currentOperation: () => operation },
      writeGuard: { assertWritable: () => undefined },
      activity,
      clock,
      logger,
      repeat,
    });

    await timed.start();
    timed.stop();

    expect(repeat).toHaveBeenCalledTimes(1);
    expect(off).toHaveBeenCalledTimes(1);
  });
});
