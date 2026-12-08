import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createWriteGuard } from '../../core/write-guard';
import { createFakeClock } from '../../platform/clock';
import {
  BACKUP_STALE_SECONDS,
  createBackupLock,
  DASHBOARD_STALE_SECONDS,
  HEARTBEAT_INTERVAL_MS,
  type BackupLock,
  type Repeater,
} from './lock';
import { serializeOwnerFile } from './lock-file';

const NOW = new Date('2026-03-04T05:00:00.000Z');
const NOW_SECONDS = NOW.getTime() / 1000;
const HOUR = 3600;
const MINUTE = 60;

let runDir: string;
const clock = createFakeClock(NOW);
const logger = { info: vi.fn(), warn: vi.fn() };
const activity = { record: vi.fn().mockResolvedValue(undefined) };

const lockDir = () => path.join(runDir, 'backup.lock');
const ownerFile = () => path.join(lockDir(), 'owner');
const readOwner = () => readFileSync(ownerFile(), 'utf8');
const leftovers = () => readdirSync(runDir).filter((name) => name.startsWith('backup.lock.stale-'));

beforeEach(() => {
  runDir = mkdtempSync(path.join(tmpdir(), 'dz-backup-lock-'));
  clock.set(NOW);
  logger.info.mockClear();
  logger.warn.mockClear();
  activity.record.mockClear();
});

afterEach(() => {
  rmSync(runDir, { recursive: true, force: true });
});

const NO_HEARTBEAT: Repeater = () => () => undefined;

function makeLock(overrides: { repeat?: Repeater; blocked?: boolean } = {}): BackupLock {
  const guard = createWriteGuard(
    overrides.blocked
      ? { ok: false, failures: [{ dir: 'run', reason: 'NOT_WRITABLE' }] }
      : { ok: true },
  );
  return createBackupLock({
    runDir,
    writeGuard: guard,
    clock,
    logger,
    activity,
    repeat: overrides.repeat ?? NO_HEARTBEAT,
  });
}

// What backup.sh does: mkdir, then the owner file with the owner and the time.
function scriptTakesTheLock(secondsAgo: number): void {
  mkdirSync(lockDir());
  writeFileSync(
    ownerFile(),
    serializeOwnerFile({ owner: 'backup', acquiredAt: NOW_SECONDS - secondsAgo }),
  );
}

function dashboardLockWith(options: { acquiredAgo: number; heartbeatAgo: number }): void {
  mkdirSync(lockDir());
  writeFileSync(
    ownerFile(),
    serializeOwnerFile({
      owner: 'dashboard',
      token: 'f'.repeat(32),
      purpose: 'start',
      acquiredAt: NOW_SECONDS - options.acquiredAgo,
      heartbeatAt: NOW_SECONDS - options.heartbeatAgo,
    }),
  );
}

async function refusalOf(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('acquire and release', () => {
  it('creates the directory with the owner file and returns the token', async () => {
    const token = await makeLock().acquire('start');

    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(readOwner()).toBe(
      [
        'owner=dashboard',
        `token=${token}`,
        'purpose=start',
        `acquired_at=${NOW_SECONDS}`,
        `heartbeat_at=${NOW_SECONDS}`,
        '',
      ].join('\n'),
    );
    expect(readdirSync(lockDir())).toEqual(['owner']);
  });

  it('gives a different token each time', async () => {
    const lock = makeLock();
    const first = await lock.acquire('start');
    await lock.release(first);

    expect(await lock.acquire('stop')).not.toBe(first);
  });

  it('removes the directory when released with the right token', async () => {
    const lock = makeLock();
    const token = await lock.acquire('write');

    expect(await lock.release(token)).toBe(true);

    expect(readdirSync(runDir)).toEqual([]);
    expect(await lock.status()).toEqual({ held: false });
  });

  it('changes nothing when released with another token', async () => {
    const lock = makeLock();
    const token = await lock.acquire('write');
    const before = readOwner();

    expect(await lock.release('0'.repeat(32))).toBe(false);

    expect(readOwner()).toBe(before);
    expect(await lock.release(token)).toBe(true);
  });

  it('never removes the lock of the backup script', async () => {
    scriptTakesTheLock(60);
    const before = readOwner();

    expect(await makeLock().release('0'.repeat(32))).toBe(false);

    expect(readOwner()).toBe(before);
  });

  it('releases nothing when there is no lock', async () => {
    expect(await makeLock().release('0'.repeat(32))).toBe(false);
  });

  it('can take the lock again after a release', async () => {
    const lock = makeLock();
    await lock.release(await lock.acquire('start'));

    await expect(lock.acquire('stop')).resolves.toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('a lock held by the backup', () => {
  it('refuses with BACKUP_RUNNING and the time it started, and writes nothing', async () => {
    scriptTakesTheLock(10 * MINUTE);
    const before = readOwner();

    const error = await refusalOf(makeLock().acquire('start'));

    expect(error.code).toBe('BACKUP_RUNNING');
    expect(error.details).toEqual({ since: new Date((NOW_SECONDS - 600) * 1000).toISOString() });
    expect(readOwner()).toBe(before);
    expect(readdirSync(lockDir())).toEqual(['owner']);
    expect(activity.record).not.toHaveBeenCalled();
  });

  it('is reported by status as held by the backup, not abandoned', async () => {
    scriptTakesTheLock(10 * MINUTE);

    expect(await makeLock().status()).toEqual({
      held: true,
      owner: 'backup',
      since: new Date((NOW_SECONDS - 600) * 1000),
      stale: false,
    });
  });

  it('is still alive just under the limit', async () => {
    scriptTakesTheLock(BACKUP_STALE_SECONDS - 1);

    expect((await refusalOf(makeLock().acquire('start'))).code).toBe('BACKUP_RUNNING');
  });

  it('is abandoned after 5 hours: taken by rename, logged and recorded in the Activity', async () => {
    scriptTakesTheLock(5 * HOUR);
    const lock = makeLock();

    expect(await lock.status()).toMatchObject({ held: true, owner: 'backup', stale: true });
    const token = await lock.acquire('start');

    expect(readOwner()).toContain(`token=${token}`);
    expect(leftovers()).toEqual([]);
    expect(activity.record).toHaveBeenCalledTimes(1);
    expect(activity.record).toHaveBeenCalledWith({
      actor: 'system',
      action: 'backup.lock_recovered',
      details: {
        owner: 'backup',
        since: new Date((NOW_SECONDS - 5 * HOUR) * 1000).toISOString(),
      },
    });
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('keeps the blocking, with the reason in the log, when the rename is not allowed', async () => {
    scriptTakesTheLock(5 * HOUR);
    const fs = await import('node:fs/promises');
    const rename = vi
      .spyOn(fs.default, 'rename')
      .mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'EACCES' }));

    const error = await refusalOf(makeLock().acquire('start'));
    rename.mockRestore();

    expect(error.code).toBe('BACKUP_RUNNING');
    expect(readOwner()).toContain('owner=backup');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'EACCES' }),
      expect.stringContaining('could not recover'),
    );
    expect(activity.record).not.toHaveBeenCalled();
  });
});

describe('a lock held by the dashboard', () => {
  it('is abandoned when the heartbeat is 6 minutes old', async () => {
    dashboardLockWith({ acquiredAgo: 20 * MINUTE, heartbeatAgo: 6 * MINUTE });
    const lock = makeLock();

    expect(await lock.status()).toMatchObject({ held: true, owner: 'dashboard', stale: true });
    await expect(lock.acquire('stop')).resolves.toMatch(/^[0-9a-f]{32}$/);

    expect(activity.record).toHaveBeenCalledWith({
      actor: 'system',
      action: 'backup.lock_recovered',
      details: {
        owner: 'dashboard',
        since: new Date((NOW_SECONDS - 20 * MINUTE) * 1000).toISOString(),
      },
    });
  });

  it('is busy when the heartbeat is 2 minutes old, even if it was taken long ago', async () => {
    dashboardLockWith({ acquiredAgo: 25 * MINUTE, heartbeatAgo: 2 * MINUTE });
    const lock = makeLock();

    expect(await lock.status()).toMatchObject({ held: true, owner: 'dashboard', stale: false });
    const error = await refusalOf(lock.acquire('stop'));

    expect(error.code).toBe('CONFLICT');
    expect(activity.record).not.toHaveBeenCalled();
  });

  it('counts a heartbeat missing from the file as the time it was taken', async () => {
    mkdirSync(lockDir());
    writeFileSync(
      ownerFile(),
      serializeOwnerFile({
        owner: 'dashboard',
        token: 'a'.repeat(32),
        purpose: 'start',
        acquiredAt: NOW_SECONDS - (DASHBOARD_STALE_SECONDS + 1),
      }),
    );

    expect(await makeLock().status()).toMatchObject({ owner: 'dashboard', stale: true });
  });
});

describe('a directory without a readable owner file', () => {
  it.each([
    ['without an owner file', undefined],
    ['with an empty owner file', ''],
    ['with an owner file that is not valid', 'owner=\u0000'],
  ])('is treated as the backup, %s', async (_name, content) => {
    mkdirSync(lockDir());
    if (content !== undefined) writeFileSync(ownerFile(), content);
    const modified = new Date((NOW_SECONDS - 2 * MINUTE) * 1000);
    utimesSync(lockDir(), modified, modified);

    expect(await makeLock().status()).toEqual({
      held: true,
      owner: 'backup',
      since: modified,
      stale: false,
    });
    expect((await refusalOf(makeLock().acquire('start'))).code).toBe('BACKUP_RUNNING');
  });

  it('is abandoned when the folder is older than the limit', async () => {
    mkdirSync(lockDir());
    const modified = new Date((NOW_SECONDS - 5 * HOUR) * 1000);
    utimesSync(lockDir(), modified, modified);

    await expect(makeLock().acquire('start')).resolves.toMatch(/^[0-9a-f]{32}$/);
    expect(activity.record).toHaveBeenCalledTimes(1);
  });
});

describe('status', () => {
  it('says the lock is free when there is no directory', async () => {
    expect(await makeLock().status()).toEqual({ held: false });
  });

  it('reads the disk every time', async () => {
    const lock = makeLock();
    expect(await lock.status()).toEqual({ held: false });

    scriptTakesTheLock(60);
    expect(await lock.status()).toMatchObject({ held: true, owner: 'backup' });
  });
});

describe('two takings of the same abandoned lock at once', () => {
  it('lets only one win, and records the recovery once', async () => {
    scriptTakesTheLock(6 * HOUR);

    const results = await Promise.allSettled([
      makeLock().acquire('start'),
      makeLock().acquire('stop'),
    ]);

    const winners = results.filter((result) => result.status === 'fulfilled');
    const losers = results.filter((result) => result.status === 'rejected');
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0]?.reason).toBeInstanceOf(AppError);
    expect(['BACKUP_RUNNING', 'CONFLICT']).toContain((losers[0]?.reason as AppError).code);
    expect(activity.record).toHaveBeenCalledTimes(1);
    expect(leftovers()).toEqual([]);
    expect(readOwner()).toContain(`token=${(winners[0] as PromiseFulfilledResult<string>).value}`);
  });

  it('lets only one win on a lock that is free', async () => {
    const results = await Promise.allSettled([
      makeLock().acquire('start'),
      makeLock().acquire('stop'),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('writes blocked by the self-check', () => {
  it('refuses with WRITES_BLOCKED and touches nothing', async () => {
    const error = await refusalOf(makeLock({ blocked: true }).acquire('start'));

    expect(error.code).toBe('WRITES_BLOCKED');
    expect(readdirSync(runDir)).toEqual([]);
  });

  it('refuses even when the backup is running', async () => {
    scriptTakesTheLock(60);

    expect((await refusalOf(makeLock({ blocked: true }).acquire('start'))).code).toBe(
      'WRITES_BLOCKED',
    );
  });
});

describe('heartbeat', () => {
  function manualRepeater() {
    const tasks: { run: () => Promise<void>; ms: number; stopped: boolean }[] = [];
    const repeat: Repeater = (run, ms) => {
      const task = { run, ms, stopped: false };
      tasks.push(task);
      return () => {
        task.stopped = true;
      };
    };
    return { repeat, tasks };
  }

  const heartbeatOf = () => /heartbeat_at=(\d+)/.exec(readOwner())?.[1];

  it('is scheduled every 60 seconds while the lock is held', async () => {
    const { repeat, tasks } = manualRepeater();

    await makeLock({ repeat }).acquire('start');

    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.ms).toBe(HEARTBEAT_INTERVAL_MS);
    expect(HEARTBEAT_INTERVAL_MS).toBe(60_000);
  });

  it('refreshes heartbeat_at, keeping the token and the time it was taken', async () => {
    const { repeat, tasks } = manualRepeater();
    const lock = makeLock({ repeat });
    const token = await lock.acquire('start');

    clock.advance(60_000);
    await tasks[0]?.run();
    expect(heartbeatOf()).toBe(String(NOW_SECONDS + 60));

    clock.advance(60_000);
    await tasks[0]?.run();
    expect(heartbeatOf()).toBe(String(NOW_SECONDS + 120));
    expect(readOwner()).toContain(`token=${token}`);
    expect(readOwner()).toContain(`acquired_at=${NOW_SECONDS}`);
    expect(readdirSync(lockDir())).toEqual(['owner']);
  });

  it('keeps the lock alive for longer than the abandoned limit', async () => {
    const { repeat, tasks } = manualRepeater();
    const lock = makeLock({ repeat });
    await lock.acquire('start');

    for (let minute = 0; minute < 20; minute++) {
      clock.advance(60_000);
      await tasks[0]?.run();
    }

    expect(await lock.status()).toMatchObject({ owner: 'dashboard', stale: false });
  });

  it('stops when the lock is released', async () => {
    const { repeat, tasks } = manualRepeater();
    const lock = makeLock({ repeat });

    await lock.release(await lock.acquire('start'));

    expect(tasks[0]?.stopped).toBe(true);
  });

  it('stops, without writing, when the lock is no longer ours', async () => {
    const { repeat, tasks } = manualRepeater();
    await makeLock({ repeat }).acquire('start');
    rmSync(lockDir(), { recursive: true });
    scriptTakesTheLock(30);
    const before = readOwner();

    await tasks[0]?.run();

    expect(tasks[0]?.stopped).toBe(true);
    expect(readOwner()).toBe(before);
    expect(logger.warn).toHaveBeenCalled();
  });
});
