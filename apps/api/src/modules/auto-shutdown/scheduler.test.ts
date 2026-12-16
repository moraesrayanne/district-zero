import {
  type AutoShutdownSuspendedDetails,
  type OnlinePlayers,
  type ServerStatus,
} from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createFakeClock, type FakeClock } from '../../platform/clock';
import { activity as activityTable } from '../../platform/db/schema';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { type BackupLockStatus, type BackupStatus } from '../backup';
import { type OperationOutcome } from '../server';
import { createAutoShutdownScheduler, ROUND_INTERVAL_MS } from './scheduler';
import { createSettingsFixture } from './test-support';

// 12:00 in Brasilia, far from the window of the backup.
const NOON = new Date('2026-12-16T15:00:00.000Z');
const MINUTE = 60_000;
const SECRET_NAME = 'Nome-De-Teste-Unico';

const empty = (emptySince: Date): OnlinePlayers => ({
  certainty: 'known',
  players: [],
  emptySince: emptySince.toISOString(),
  checkedAt: NOON.toISOString(),
});

const unknown: OnlinePlayers = {
  certainty: 'unknown',
  reason: 'LOG_UNREADABLE',
  checkedAt: NOON.toISOString(),
};

const backupStatus = (extra: Partial<BackupStatus> = {}): BackupStatus => ({
  state: 'ok',
  reason: null,
  lastRun: null,
  lastSuccessAt: null,
  occurrenceKey: null,
  ...extra,
});

let database: TestDatabase;
let clock: FakeClock;

beforeEach(() => {
  database = createTestDatabase();
  clock = createFakeClock(NOON);
});
afterEach(() => database.cleanup());

function createRig() {
  const fixture = createSettingsFixture(database.db, clock);
  const world = {
    status: 'on' as ServerStatus,
    players: empty(NOON),
    refreshed: null as OnlinePlayers | null,
    operation: null as object | null,
    lock: { held: false } as BackupLockStatus,
    backup: backupStatus(),
    writesOk: true,
  };
  const outcome: OperationOutcome = {
    operationId: 1,
    kind: 'stop',
    status: 'succeeded',
    errorCode: null,
  };
  const run = vi.fn<(kind: string, requester: unknown) => Promise<unknown>>(() =>
    Promise.resolve({ operation: {}, finished: Promise.resolve(outcome) }),
  );
  const refresh = vi.fn(() => {
    if (world.refreshed) world.players = world.refreshed;
    return Promise.resolve(world.players);
  });
  const timer: { task: (() => Promise<void>) | null } = { task: null };
  const stopRepeating = vi.fn();
  const scheduler = createAutoShutdownScheduler({
    settings: fixture.autoShutdown,
    server: { state: () => ({ status: world.status }) as never },
    players: { current: () => world.players, refresh },
    executor: { run: run as never, currentOperation: () => world.operation as never },
    backupLock: { status: () => Promise.resolve(world.lock) },
    backup: { getStatus: () => Promise.resolve(world.backup) },
    writeGuard: { status: () => (world.writesOk ? { ok: true } : ({ ok: false } as never)) },
    activity: fixture.activity,
    events: fixture.events,
    clock,
    logger: fixture.logger,
    repeat: (repeated, ms) => {
      expect(ms).toBe(ROUND_INTERVAL_MS);
      timer.task = repeated;
      return stopRepeating;
    },
  });
  return {
    ...fixture,
    scheduler,
    world,
    run,
    refresh,
    stopRepeating,
    tick: () => timer.task?.() ?? Promise.resolve(),
    // A round after `ms` of the clock.
    after: async (ms: number) => {
      clock.advance(ms);
      await scheduler.refresh();
    },
    enable: (minutes = 30) => fixture.autoShutdown.update(1, { enabled: true, minutes }),
    activity$: async () =>
      (await database.db.select().from(activityTable)).filter(
        (row) => row.action !== 'autoshutdown.changed',
      ),
  };
}

const held = (): BackupLockStatus => ({ held: true, owner: 'backup', since: NOON, stale: false });
type Rig = ReturnType<typeof createRig>;

const stopRequester = { author: { kind: 'system' } };

describe('the shutdown', () => {
  it('asks the executor for a stop as the system when the countdown ends', async () => {
    const rig = createRig();
    await rig.enable(30);
    await rig.scheduler.start();
    expect(rig.scheduler.status().phase).toBe('counting');

    await rig.after(29 * MINUTE);
    expect(rig.run).not.toHaveBeenCalled();

    await rig.after(MINUTE);
    expect(rig.run).toHaveBeenCalledExactlyOnceWith('stop', stopRequester);
  });

  it('reads the players again and saves the time of the shutdown', async () => {
    const rig = createRig();
    await rig.enable(10);
    await rig.scheduler.start();
    rig.refresh.mockClear();

    await rig.after(10 * MINUTE);

    expect(rig.refresh).toHaveBeenCalledOnce();
    expect(await rig.autoShutdown.lastIdleStopAt()).toEqual(clock.now());
    expect(rig.scheduler.status()).toEqual({ phase: 'idle' });
  });

  it('does not ask the executor when the second check finds a player', async () => {
    const rig = createRig();
    await rig.enable(10);
    await rig.scheduler.start();
    rig.world.refreshed = {
      certainty: 'known',
      players: [{ name: SECRET_NAME, since: NOON.toISOString() }],
      emptySince: null,
      checkedAt: NOON.toISOString(),
    };

    await rig.after(10 * MINUTE);

    expect(rig.run).not.toHaveBeenCalled();
    expect(rig.scheduler.status()).toEqual({ phase: 'paused' });
  });

  it('does not shut down when the second check cannot read the players, and records the doubt', async () => {
    const rig = createRig();
    await rig.enable(10);
    await rig.scheduler.start();
    rig.world.refreshed = unknown;

    await rig.after(10 * MINUTE);

    expect(rig.run).not.toHaveBeenCalled();
    expect(rig.scheduler.status()).toMatchObject({
      phase: 'suspended',
      reason: 'players_unknown',
    });
    const [record] = await rig.activity$();
    expect(record).toMatchObject({ action: 'autoshutdown.suspended', actorUserId: null });
    expect(record?.details).toEqual({
      reason: 'players_unknown',
    } satisfies AutoShutdownSuspendedDetails);
  });

  it('does not shut down while the function is off', async () => {
    const rig = createRig();
    await rig.scheduler.start();

    await rig.after(5 * 60 * MINUTE);

    expect(rig.run).not.toHaveBeenCalled();
    expect(rig.scheduler.status()).toEqual({ phase: 'off' });
  });
});

describe('players', () => {
  it('pauses when a player joins at 29 minutes and counts from zero when they leave', async () => {
    const rig = createRig();
    await rig.enable(30);
    await rig.scheduler.start();
    await rig.after(29 * MINUTE);

    rig.world.players = {
      certainty: 'known',
      players: [{ name: SECRET_NAME, since: clock.now().toISOString() }],
      emptySince: null,
      checkedAt: clock.now().toISOString(),
    };
    await rig.after(5_000);
    expect(rig.scheduler.status()).toEqual({ phase: 'paused' });

    rig.world.players = empty(clock.now());
    await rig.after(5_000);
    const left = clock.now();
    expect(rig.scheduler.status()).toEqual({
      phase: 'counting',
      startedAt: left.toISOString(),
      until: new Date(left.getTime() + 30 * MINUTE).toISOString(),
    });

    await rig.after(29 * MINUTE);
    expect(rig.run).not.toHaveBeenCalled();
    await rig.after(MINUTE);
    expect(rig.run).toHaveBeenCalledOnce();
  });
});

describe('the executor refuses', () => {
  it.each([
    ['BACKUP_RUNNING', 'backup_running'],
    ['SERVER_BUSY', 'operation_running'],
  ] as const)('%s: waits (%s), restarts the count and only logs it', async (code, reason) => {
    const rig = createRig();
    await rig.enable(10);
    await rig.scheduler.start();
    rig.run.mockRejectedValueOnce(new AppError(code));

    await rig.after(10 * MINUTE);

    expect(rig.scheduler.status()).toMatchObject({ phase: 'suspended', reason });
    expect(await rig.activity$()).toEqual([]);
    expect(rig.lines().filter((line) => line.reason === reason)).toHaveLength(1);

    await rig.after(5_000);
    const restarted = clock.now();
    expect(rig.scheduler.status()).toEqual({
      phase: 'counting',
      startedAt: restarted.toISOString(),
      until: new Date(restarted.getTime() + 10 * MINUTE).toISOString(),
    });
    expect(await rig.activity$()).toEqual([]);
    expect(rig.run).toHaveBeenCalledOnce();
  });

  it.each([
    ['CONTROLLER_UNAVAILABLE', 'controller_unreachable'],
    ['INVALID_SERVER_STATE', 'server_problem'],
    ['WRITES_BLOCKED', 'writes_blocked'],
  ] as const)('%s: records the doubt as %s and the end of it', async (code, reason) => {
    const rig = createRig();
    await rig.enable(10);
    await rig.scheduler.start();
    rig.run.mockRejectedValueOnce(new AppError(code));

    await rig.after(10 * MINUTE);
    await rig.after(5_000);

    const actions = (await rig.activity$()).map((row) => [row.action, row.details]);
    expect(actions).toEqual([
      ['autoshutdown.suspended', { reason }],
      ['autoshutdown.resumed', { from: reason }],
    ]);
  });

  it('logs an error, does not throw and doubts the server for any other failure', async () => {
    const rig = createRig();
    await rig.enable(10);
    await rig.scheduler.start();
    rig.run.mockRejectedValueOnce(new Error('boom'));

    await rig.after(10 * MINUTE);

    expect(rig.scheduler.status()).toMatchObject({ phase: 'suspended', reason: 'server_problem' });
    expect(rig.lines().some((line) => line.level === 50)).toBe(true);
    expect((await rig.activity$()).map((row) => row.action)).toEqual(['autoshutdown.suspended']);
  });
});

describe('what the rounds read', () => {
  it.each([
    ['the server is not on', (rig: Rig) => (rig.world.status = 'starting'), 'idle'],
    ['an operation is running', (rig: Rig) => (rig.world.operation = {}), 'operation_running'],
    ['the backup holds the lock', (rig: Rig) => (rig.world.lock = held()), 'backup_running'],
    ['the writes are blocked', (rig: Rig) => (rig.world.writesOk = false), 'writes_blocked'],
    [
      'the controller is out',
      (rig: Rig) => (rig.world.status = 'offline'),
      'controller_unreachable',
    ],
    ['the game has a problem', (rig: Rig) => (rig.world.status = 'problem'), 'server_problem'],
    ['the players are unknown', (rig: Rig) => (rig.world.players = unknown), 'players_unknown'],
  ])('does not count when %s', async (_name, change, expected) => {
    const rig = createRig();
    await rig.enable(10);
    change(rig);

    await rig.scheduler.start();
    await rig.after(60 * MINUTE);

    const status = rig.scheduler.status();
    expect(status.phase === 'suspended' ? status.reason : status.phase).toBe(expected);
    expect(rig.run).not.toHaveBeenCalled();
  });

  it('ignores the lock of the dashboard and a stale lock of the backup', async () => {
    const rig = createRig();
    await rig.enable(10);
    rig.world.lock = { held: true, owner: 'dashboard', since: NOON, stale: false };
    await rig.scheduler.start();
    expect(rig.scheduler.status().phase).toBe('counting');

    rig.world.lock = { held: true, owner: 'backup', since: NOON, stale: true };
    await rig.after(5_000);
    expect(rig.scheduler.status().phase).toBe('counting');
  });

  it('waits in the window of the backup until today backup is done', async () => {
    const rig = createRig();
    await rig.enable(10);
    // 02:50 in Brasilia.
    clock.set(new Date('2026-12-16T05:50:00.000Z'));
    await rig.scheduler.start();
    expect(rig.scheduler.status()).toMatchObject({ phase: 'suspended', reason: 'backup_window' });

    // 03:20, the backup of today finished: the window is over and the count starts from zero.
    clock.set(new Date('2026-12-16T06:20:00.000Z'));
    rig.world.backup = backupStatus({
      lastRun: {
        startedAt: new Date('2026-12-16T06:00:00.000Z'),
        finishedAt: new Date('2026-12-16T06:15:00.000Z'),
        status: 'success',
        reason: null,
      },
    });
    await rig.scheduler.refresh();
    expect(rig.scheduler.status()).toMatchObject({ phase: 'counting' });
    expect(await rig.activity$()).toEqual([]);
  });

  it('keeps waiting in the window when the backup of today has not finished, until the reserve limit', async () => {
    const rig = createRig();
    await rig.enable(10);
    rig.world.backup = backupStatus({
      lastRun: {
        startedAt: new Date('2026-12-15T06:00:00.000Z'),
        finishedAt: new Date('2026-12-15T06:15:00.000Z'),
        status: 'success',
        reason: null,
      },
    });
    clock.set(new Date('2026-12-16T07:59:00.000Z'));
    await rig.scheduler.start();
    expect(rig.scheduler.status()).toMatchObject({ phase: 'suspended', reason: 'backup_window' });

    clock.set(new Date('2026-12-16T08:00:00.000Z'));
    await rig.scheduler.refresh();
    expect(rig.scheduler.status().phase).toBe('counting');
  });
});

describe('the situation', () => {
  it('is published only when it changes: 30 equal rounds make one event', async () => {
    const rig = createRig();
    await rig.enable(30);
    await rig.scheduler.start();
    const before = rig.published.length;

    for (let round = 0; round < 30; round += 1) await rig.after(5_000);

    expect(rig.published).toHaveLength(before);
    expect(rig.published.at(-1)).toMatchObject({ data: { status: { phase: 'counting' } } });
  });

  it('is what GET answers, and the off switch wins at once', async () => {
    const rig = createRig();
    await rig.enable(30);
    await rig.scheduler.start();
    expect((await rig.autoShutdown.state()).status.phase).toBe('counting');

    await rig.autoShutdown.update(1, { enabled: false });
    expect((await rig.autoShutdown.state()).status).toEqual({ phase: 'off' });
    await rig.scheduler.refresh();
    expect(rig.scheduler.status()).toEqual({ phase: 'off' });
    expect(rig.run).not.toHaveBeenCalled();
  });

  it('calculates at once when the minutes change', async () => {
    const rig = createRig();
    await rig.enable(60);
    await rig.scheduler.start();

    await rig.autoShutdown.update(1, { minutes: 30 });
    await rig.scheduler.refresh();

    expect(rig.scheduler.status()).toMatchObject({
      phase: 'counting',
      until: new Date(NOON.getTime() + 30 * MINUTE).toISOString(),
    });
  });

  it('calculates at once when the function is turned on', async () => {
    const rig = createRig();
    await rig.scheduler.start();
    expect(rig.scheduler.status()).toEqual({ phase: 'off' });

    await rig.enable(30);
    await rig.scheduler.refresh();

    expect(rig.scheduler.status().phase).toBe('counting');
  });

  it('runs a round on a server.state or players event and on every tick', async () => {
    const rig = createRig();
    await rig.enable(30);
    await rig.scheduler.start();
    rig.world.status = 'off';

    rig.events.publish({
      type: 'server.state',
      data: {} as never,
    });
    await rig.scheduler.refresh();
    expect(rig.scheduler.status()).toEqual({ phase: 'idle' });

    rig.world.status = 'on';
    await rig.tick();
    expect(rig.scheduler.status().phase).toBe('counting');
  });

  it('never carries a name of a player to the events, the Activity or the log', async () => {
    const rig = createRig();
    await rig.enable(10);
    rig.world.players = {
      certainty: 'known',
      players: [{ name: SECRET_NAME, since: NOON.toISOString() }],
      emptySince: null,
      checkedAt: NOON.toISOString(),
    };
    await rig.scheduler.start();
    rig.world.players = unknown;
    await rig.after(5_000);
    rig.world.players = empty(clock.now());
    await rig.after(10 * MINUTE);

    expect(JSON.stringify(rig.published)).not.toContain(SECRET_NAME);
    expect(JSON.stringify(await database.db.select().from(activityTable))).not.toContain(
      SECRET_NAME,
    );
    expect(rig.text()).not.toContain(SECRET_NAME);
  });
});

describe('start and stop', () => {
  it('stops the timer and ignores what comes after', async () => {
    const rig = createRig();
    await rig.enable(30);
    await rig.scheduler.start();

    rig.scheduler.stop();
    rig.world.status = 'off';
    rig.events.publish({ type: 'players', data: empty(NOON) });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(rig.stopRepeating).toHaveBeenCalledOnce();
    expect(rig.scheduler.status().phase).toBe('counting');
  });

  it('starts the count from zero after a restart of the API', async () => {
    const rig = createRig();
    await rig.enable(30);
    await rig.scheduler.start();
    await rig.after(20 * MINUTE);
    rig.scheduler.stop();

    const restarted = createRig();
    await restarted.scheduler.start();

    expect(restarted.scheduler.status()).toMatchObject({
      phase: 'counting',
      startedAt: clock.now().toISOString(),
      until: new Date(clock.now().getTime() + 30 * MINUTE).toISOString(),
    });
  });
});
