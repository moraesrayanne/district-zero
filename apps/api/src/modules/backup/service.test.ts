import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClock, type FakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { activity as activityTable } from '../../platform/db/schema';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import { type BackupLockStatus } from './lock';
import { createResultReader } from './reader';
import { createBackupRunsRepository } from './repository';
import { createBackupService } from './service';
import { type BackupStatus } from './status';

const FIXTURES = new URL('../../../test/fixtures/backup/', import.meta.url);
const fixture = (name: string) => new URL(name, FIXTURES);

let runDir: string;
let target: string;
let database: TestDatabase;
let clock: FakeClock;
let lock: BackupLockStatus;
beforeEach(() => {
  runDir = mkdtempSync(path.join(tmpdir(), 'dz-backup-service-'));
  target = path.join(runDir, 'backup-result.json');
  database = createTestDatabase();
  clock = createFakeClock(new Date('2026-01-03T12:00:00Z'));
  lock = { held: false };
});
afterEach(() => {
  database.cleanup();
  rmSync(runDir, { recursive: true, force: true });
});

const put = (name: string) => {
  copyFileSync(fixture(name), target);
};

// A service as the composition root builds it; `again` makes another one over the same folder and
// database, like an API that restarted.
function build() {
  const captured = createCapturedLogger({ env: 'test', logLevel: 'info' });
  const events = new EventBus();
  const activity = createActivity(database.db, { clock, events, logger: captured.logger });
  const ticks: (() => Promise<void>)[] = [];
  const stops = vi.fn();
  const service = createBackupService({
    reader: createResultReader({ runDir, logger: captured.logger }),
    lock: { status: () => Promise.resolve(lock) },
    repository: createBackupRunsRepository(database.db),
    activity,
    clock,
    logger: captured.logger,
    repeat: (task) => {
      ticks.push(task);
      return stops;
    },
  });
  return { service, captured, ticks, stops };
}

const recorded = async () => database.db.select().from(activityTable);

describe('backup status', () => {
  it('reads a failure, says the reason and records one backup.failed by the System', async () => {
    put('failure-lock_timeout.json');
    const { service } = build();

    await service.refresh();

    expect(await service.getStatus()).toMatchObject({ state: 'failed', reason: 'lock_timeout' });
    expect(await recorded()).toMatchObject([
      {
        actorUserId: null,
        action: 'backup.failed',
        details: { reason: 'lock_timeout', key: 'run:2026-01-03T06:00:01.000Z' },
      },
    ]);
  });

  it('records a failure that is seen twice, even after a restart, once', async () => {
    put('failure-restic_failed.json');
    const first = build();
    await first.service.refresh();
    await first.service.refresh();
    clock.advance(60_000);

    const restarted = build();
    await restarted.service.refresh();

    expect(await recorded()).toHaveLength(1);
  });

  it('records each failure that is a different run', async () => {
    put('failure-restic_failed.json');
    const { service } = build();
    await service.refresh();

    put('failure-unknown.json');
    writeFileSync(
      target,
      readFileSync(target, 'utf8').replace('2026-01-03T06:00:01Z', '2026-01-04T06:00:01Z'),
    );
    clock.set(new Date('2026-01-04T12:00:00Z'));
    await service.refresh();

    expect(await recorded()).toHaveLength(2);
  });

  it('is missed from 05:01 and records it by the System, with the key of the day', async () => {
    put('success.json');
    clock.set(new Date('2026-01-03T08:01:00Z'));
    const { service } = build();

    await service.refresh();

    expect(await service.getStatus()).toMatchObject({
      state: 'missed',
      occurrenceKey: 'missed:2026-01-03',
    });
    expect(await recorded()).toMatchObject([
      { action: 'backup.failed', details: { reason: 'missed', key: 'missed:2026-01-03' } },
    ]);
  });

  it('is still ok at 04:59 and records nothing', async () => {
    put('success.json');
    clock.set(new Date('2026-01-03T07:59:00Z'));
    const { service } = build();

    await service.refresh();

    expect((await service.getStatus()).state).toBe('ok');
    expect(await recorded()).toEqual([]);
  });

  it('is running while the lock is with the backup, and records nothing', async () => {
    put('running.json');
    clock.set(new Date('2026-01-04T06:20:00Z'));
    lock = { held: true, owner: 'backup', since: new Date('2026-01-04T06:00:05Z'), stale: false };
    const { service } = build();

    await service.refresh();

    expect((await service.getStatus()).state).toBe('running');
    expect(await recorded()).toEqual([]);
  });

  it('does not take a lock the backup left behind for a backup running', async () => {
    put('running.json');
    clock.set(new Date('2026-01-04T08:00:00Z'));
    lock = { held: true, owner: 'backup', since: new Date('2026-01-04T06:00:05Z'), stale: true };
    const { service } = build();

    expect(await service.getStatus()).toMatchObject({ state: 'failed', reason: 'interrupted' });
  });

  it('does not take the lock of the dashboard for a backup running', async () => {
    put('success.json');
    clock.set(new Date('2026-01-02T12:00:00Z'));
    lock = {
      held: true,
      owner: 'dashboard',
      since: new Date('2026-01-02T11:59:00Z'),
      stale: false,
    };
    const { service } = build();

    expect((await service.getStatus()).state).toBe('ok');
  });

  it('is unknown without the file, and invalid_result for a file that was refused', async () => {
    const { service } = build();
    expect((await service.getStatus()).state).toBe('unknown');

    put('invalid-version.json');
    expect(await service.getStatus()).toMatchObject({ state: 'failed', reason: 'invalid_result' });
  });

  it('warns once about a date in the future and accepts it as it is', async () => {
    put('success.json');
    clock.set(new Date('2025-12-01T00:00:00Z'));
    const { service, captured } = build();

    await service.refresh();
    await service.refresh();

    const warnings = captured.lines().filter((line) => String(line.msg).includes('in the future'));
    expect(warnings).toHaveLength(1);
    expect((await service.getStatus()).lastSuccessAt).toEqual(new Date('2026-01-02T06:03:40Z'));
  });
});

describe('hasRecentBackup', () => {
  it('is true with a success 25 hours ago and false with one 27 hours ago', async () => {
    put('success.json');
    const { service } = build();

    clock.set(new Date('2026-01-03T07:03:40Z'));
    expect(await service.hasRecentBackup()).toEqual({
      recent: true,
      lastSuccessAt: new Date('2026-01-02T06:03:40Z'),
    });

    clock.set(new Date('2026-01-03T09:03:40Z'));
    expect(await service.hasRecentBackup()).toEqual({
      recent: false,
      lastSuccessAt: new Date('2026-01-02T06:03:40Z'),
    });
  });

  it('counts no file as no recent backup', async () => {
    expect(await build().service.hasRecentBackup()).toEqual({ recent: false, lastSuccessAt: null });
  });

  it('remembers the last success seen even when the file later says failure with none', async () => {
    put('success.json');
    clock.set(new Date('2026-01-02T12:00:00Z'));
    const { service } = build();
    await service.refresh();

    put('never-succeeded.json');
    clock.set(new Date('2026-01-03T12:00:00Z'));

    expect(await service.hasRecentBackup()).toEqual({
      recent: false,
      lastSuccessAt: new Date('2026-01-02T06:03:40Z'),
    });
    expect((await service.getStatus()).state).toBe('failed');
  });
});

describe('onChange', () => {
  it('tells the listener once per change and nothing for the same file again', async () => {
    const { service } = build();
    const seen: BackupStatus[] = [];
    service.onChange((status) => seen.push(status));
    clock.set(new Date('2026-01-02T12:00:00Z'));

    put('success.json');
    await service.refresh();
    await service.refresh();
    expect(seen.map((status) => status.state)).toEqual(['ok']);

    put('failure-lock_timeout.json');
    clock.set(new Date('2026-01-03T12:00:00Z'));
    await service.refresh();
    await service.refresh();
    expect(seen.map((status) => status.state)).toEqual(['ok', 'failed']);
  });

  it('notices a missed window with the passing of time, with no new file', async () => {
    put('success.json');
    clock.set(new Date('2026-01-03T07:59:00Z'));
    const { service } = build();
    const seen: BackupStatus[] = [];
    service.onChange((status) => seen.push(status));
    await service.refresh();

    clock.set(new Date('2026-01-03T08:01:00Z'));
    await service.refresh();

    expect(seen.map((status) => status.state)).toEqual(['ok', 'missed']);
  });

  it('stops telling who unsubscribed, and a listener that throws does not stop the others', async () => {
    const { service } = build();
    const other = vi.fn();
    const off = service.onChange(() => {
      throw new Error('broken listener');
    });
    service.onChange(other);
    clock.set(new Date('2026-01-02T12:00:00Z'));
    put('success.json');

    await service.refresh();
    expect(other).toHaveBeenCalledTimes(1);

    off();
    put('failure-unknown.json');
    clock.set(new Date('2026-01-03T12:00:00Z'));
    await service.refresh();
    expect(other).toHaveBeenCalledTimes(2);
  });
});

describe('the cycle', () => {
  it('reads at start, again at each tick, and stops with stop()', async () => {
    const { service, ticks, stops } = build();
    const seen: BackupStatus[] = [];
    service.onChange((status) => seen.push(status));
    clock.set(new Date('2026-01-02T12:00:00Z'));

    await service.start();
    expect(seen.map((status) => status.state)).toEqual(['unknown']);

    put('success.json');
    await ticks[0]?.();
    expect(seen.map((status) => status.state)).toEqual(['unknown', 'ok']);

    service.stop();
    expect(stops).toHaveBeenCalledTimes(1);
  });

  it('keeps going when a reading breaks', async () => {
    const captured = createCapturedLogger({ env: 'test', logLevel: 'info' });
    const service = createBackupService({
      reader: { read: () => Promise.reject(new Error('disk gone')) },
      lock: { status: () => Promise.resolve({ held: false }) },
      repository: createBackupRunsRepository(database.db),
      activity: { record: vi.fn() },
      clock,
      logger: captured.logger,
      repeat: () => () => undefined,
    });

    await expect(service.refresh()).resolves.toBeUndefined();
    expect(captured.text()).toContain('could not read the result of the backup');
  });

  it('keeps a row per occurrence in backup_runs', async () => {
    put('failure-db_copy_failed.json');
    const { service } = build();

    await service.refresh();

    const { backupRuns } = await import('./schema');
    const rows = await database.db
      .select()
      .from(backupRuns)
      .where(eq(backupRuns.key, 'run:2026-01-03T06:00:01.000Z'));
    expect(rows).toMatchObject([{ status: 'failed', reason: 'db_copy_failed' }]);
  });
});
