import {
  AUTO_SHUTDOWN_LEAD_MINUTES,
  type AutoShutdownSettings,
  type AutoShutdownStatus,
  type AutoShutdownSuspendReason,
} from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import {
  decide,
  EMPTY_MEMORY,
  type DecideInput,
  type DecideMemory,
  type Decision,
} from '../../core/auto-shutdown';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { BACKUP_TOLERANCE_MS, isInBackupWindow, todayWindowStart } from '../backup';
import {
  type SchedulerActivity,
  type SchedulerBackup,
  type SchedulerBackupLock,
  type SchedulerExecutor,
  type SchedulerPlayers,
  type SchedulerServer,
  type SchedulerSettings,
  type SchedulerWriteGuard,
} from './ports';

// The same as the reading of the players: the list is redone every 5 s, so going faster gains nothing.
export const ROUND_INTERVAL_MS = 5_000;

const LEAD_MS = AUTO_SHUTDOWN_LEAD_MINUTES * 60_000;

// A real doubt goes to the Activity; the other reasons are the expected ones and only reach the log.
const DOUBTS: ReadonlySet<AutoShutdownSuspendReason> = new Set([
  'players_unknown',
  'server_problem',
  'controller_unreachable',
  'writes_blocked',
]);

// What the executor refuses with, as the reason of the doubt.
const REFUSALS: ReadonlyMap<string, AutoShutdownSuspendReason> = new Map([
  ['BACKUP_RUNNING', 'backup_running'],
  ['SERVER_BUSY', 'operation_running'],
  ['CONTROLLER_UNAVAILABLE', 'controller_unreachable'],
  ['INVALID_SERVER_STATE', 'server_problem'],
  ['WRITES_BLOCKED', 'writes_blocked'],
]);

export interface AutoShutdownSchedulerDeps {
  settings: SchedulerSettings;
  server: SchedulerServer;
  players: SchedulerPlayers;
  executor: SchedulerExecutor;
  backupLock: SchedulerBackupLock;
  backup: SchedulerBackup;
  writeGuard: SchedulerWriteGuard;
  activity: SchedulerActivity;
  events: Pick<EventBus, 'publish' | 'subscribe'>;
  clock: Clock;
  // Only reasons and codes: a name of a player never reaches the log.
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  repeat?: Repeater;
}

export interface AutoShutdownScheduler {
  // The first round, then one every 5 s until stop(). Call it after the migrations, the
  // reconciliation of the executor and the start of the supervisor and of the players.
  start(): Promise<void>;
  stop(): void;
  // One round now. A call made while a round is under way makes the round run again right after.
  refresh(): Promise<void>;
  // The last situation, from memory.
  status(): AutoShutdownStatus;
}

const signatureOf = (status: AutoShutdownStatus) =>
  JSON.stringify([
    status.phase,
    status.phase === 'suspended' ? status.reason : null,
    status.phase === 'counting' ? status.startedAt : null,
    status.phase === 'counting' ? status.until : null,
  ]);

export function createAutoShutdownScheduler(
  deps: AutoShutdownSchedulerDeps,
): AutoShutdownScheduler {
  const { settings, server, players, executor, backupLock, backup, writeGuard, activity } = deps;
  const { events, clock, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;

  let memory: DecideMemory = EMPTY_MEMORY;
  let current: AutoShutdownStatus = { phase: 'idle' };
  let published: { status: AutoShutdownStatus; signature: string } | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = true;
  const cleanups: (() => void)[] = [];

  const doubt = (reason: AutoShutdownSuspendReason, previous: DecideMemory): Decision => {
    const now = clock.now();
    const since = previous.suspension?.reason === reason ? previous.suspension.since : now;
    return {
      status: { phase: 'suspended', reason, since: since.toISOString() },
      memory: { ...EMPTY_MEMORY, suspension: { reason, since } },
      shutdown: false,
    };
  };

  async function windowOpen(now: Date): Promise<boolean> {
    if (!isInBackupWindow(now, { lead: LEAD_MS, tolerance: BACKUP_TOLERANCE_MS })) return false;
    // The window ends before the reserve limit once today's backup is done and the lock is free.
    const { state, lastRun } = await backup.getStatus();
    const finished =
      state !== 'running' && lastRun !== null && lastRun.startedAt >= todayWindowStart(now);
    return !finished;
  }

  async function gather(config: AutoShutdownSettings): Promise<DecideInput> {
    const now = clock.now();
    const lock = await backupLock.status();
    return {
      now,
      settings: config,
      serverStatus: server.state().status,
      players: players.current(),
      operationRunning: executor.currentOperation() !== null,
      writesBlocked: !writeGuard.status().ok,
      backupLockHeld: lock.held && lock.owner === 'backup' && !lock.stale,
      inBackupWindow: await windowOpen(now),
    };
  }

  async function evaluate(config: AutoShutdownSettings, base: DecideMemory): Promise<Decision> {
    try {
      return decide(await gather(config), base);
    } catch (error) {
      logger.error({ err: error }, 'could not decide on the automatic shutdown');
      return doubt('server_problem', base);
    }
  }

  function refusal(error: unknown, base: DecideMemory): Decision {
    const reason = error instanceof AppError ? REFUSALS.get(error.code) : undefined;
    if (reason) return doubt(reason, base);
    logger.error({ err: error }, 'the automatic shutdown failed');
    return doubt('server_problem', base);
  }

  async function stopServer(base: DecideMemory): Promise<Decision> {
    let handle;
    try {
      handle = await executor.run('stop', { author: { kind: 'system' } });
    } catch (error) {
      return refusal(error, base);
    }
    logger.info('the automatic shutdown started');
    void handle.finished.then((outcome) => {
      if (outcome.status !== 'failed') return;
      logger.warn({ code: outcome.errorCode }, 'the automatic shutdown did not finish');
    });
    try {
      await settings.recordIdleStop(clock.now());
    } catch (error) {
      logger.error({ err: error }, 'could not save the time of the automatic shutdown');
    }
    return { status: { phase: 'idle' }, memory: EMPTY_MEMORY, shutdown: false };
  }

  // The second check: the list is read again and everything is decided again with the new data;
  // only then the executor is asked, so a doubt that appeared in between wins.
  async function confirmAndStop(config: AutoShutdownSettings, first: Decision): Promise<Decision> {
    try {
      await players.refresh();
    } catch (error) {
      logger.error({ err: error }, 'could not read the players again before the shutdown');
      return doubt('players_unknown', first.memory);
    }
    const second = await evaluate(config, first.memory);
    if (!second.shutdown) return second;
    return stopServer(second.memory);
  }

  async function record(
    action: 'autoshutdown.suspended' | 'autoshutdown.resumed',
    details: { reason: AutoShutdownSuspendReason } | { from: AutoShutdownSuspendReason },
  ) {
    try {
      await activity.record({ actor: 'system', action, details });
    } catch (error) {
      logger.error({ err: error, action }, 'could not record the automatic shutdown');
    }
  }

  async function announce(previous: AutoShutdownStatus | null, next: AutoShutdownStatus) {
    const before = previous?.phase === 'suspended' ? previous.reason : null;
    if (next.phase === 'suspended') {
      if (!DOUBTS.has(next.reason)) {
        logger.info({ reason: next.reason }, 'the automatic shutdown waits');
        return;
      }
      logger.warn({ reason: next.reason }, 'the automatic shutdown is in doubt');
      await record('autoshutdown.suspended', { reason: next.reason });
      return;
    }
    if (before === null || !DOUBTS.has(before)) return;
    if (next.phase !== 'counting' && next.phase !== 'paused') return;
    await record('autoshutdown.resumed', { from: before });
  }

  async function settle(status: AutoShutdownStatus) {
    current = status;
    const signature = signatureOf(status);
    if (published?.signature === signature) return;
    const previous = published?.status ?? null;
    published = { status, signature };
    const event: DzEvent = { type: 'autoshutdown', data: await settings.state() };
    events.publish(event);
    await announce(previous, status);
  }

  async function round() {
    const config = await settings.get();
    let decision = await evaluate(config, memory);
    if (decision.shutdown) decision = await confirmAndStop(config, decision);
    memory = decision.memory;
    await settle(decision.status);
  }

  function refresh(): Promise<void> {
    if (running !== null) {
      again = true;
      return running;
    }
    const loop = (async () => {
      do {
        again = false;
        try {
          await round();
        } catch (error) {
          logger.error({ err: error }, 'a round of the automatic shutdown failed');
        }
      } while (again && !stopped);
    })().finally(() => {
      running = null;
    });
    running = loop;
    return loop;
  }

  const trigger = () => {
    if (!stopped) void refresh();
  };

  return {
    async start() {
      if (!stopped) return;
      stopped = false;
      settings.setStatusSource((config) => {
        if (!config.enabled) return { phase: 'off' };
        return current.phase === 'off' ? { phase: 'idle' } : current;
      });
      cleanups.push(
        settings.onChange(trigger),
        events.subscribe((event) => {
          if (event.type === 'server.state' || event.type === 'players') trigger();
        }),
      );
      await refresh();
      cleanups.push(repeat(refresh, ROUND_INTERVAL_MS));
    },

    stop() {
      stopped = true;
      for (const cleanup of cleanups.splice(0)) cleanup();
    },

    refresh,
    status: () => current,
  };
}
