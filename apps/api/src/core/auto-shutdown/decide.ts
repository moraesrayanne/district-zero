import type {
  AutoShutdownSettings,
  AutoShutdownStatus,
  AutoShutdownSuspendReason,
  OnlinePlayers,
  ServerStatus,
} from '@dz/shared';

// The countdown never ends sooner than this after the time is changed, so a change to less than
// what already passed does not shut the server down in the same round.
export const MIN_REMAINING_AFTER_CHANGE_MS = 60_000;

const MINUTE_MS = 60_000;

export interface DecideInput {
  now: Date;
  settings: AutoShutdownSettings;
  serverStatus: ServerStatus;
  players: OnlinePlayers;
  operationRunning: boolean;
  writesBlocked: boolean;
  // The lock of the backup script, not the one of the dashboard.
  backupLockHeld: boolean;
  inBackupWindow: boolean;
}

// What the next round remembers of this one. Empty after the API restarts, which restarts the
// countdown from zero.
export interface DecideMemory {
  // Since when every condition to count holds, or null.
  certainSince: Date | null;
  lastUntil: Date | null;
  // The `minutes` that `lastUntil` was computed with.
  lastMinutes: number | null;
  suspension: { reason: AutoShutdownSuspendReason; since: Date } | null;
}

export interface Decision {
  status: AutoShutdownStatus;
  memory: DecideMemory;
  // True only together with the `counting` phase.
  shutdown: boolean;
}

export const EMPTY_MEMORY: DecideMemory = {
  certainSince: null,
  lastUntil: null,
  lastMinutes: null,
  suspension: null,
};

function restart(status: AutoShutdownStatus): Decision {
  return { status, memory: EMPTY_MEMORY, shutdown: false };
}

function suspend(reason: AutoShutdownSuspendReason, now: Date, memory: DecideMemory): Decision {
  const since = memory.suspension?.reason === reason ? memory.suspension.since : now;
  return {
    status: { phase: 'suspended', reason, since: since.toISOString() },
    memory: { ...EMPTY_MEMORY, suspension: { reason, since } },
    shutdown: false,
  };
}

function suspendReason(input: DecideInput): AutoShutdownSuspendReason | null {
  if (input.writesBlocked) return 'writes_blocked';
  if (input.operationRunning) return 'operation_running';
  if (input.backupLockHeld) return 'backup_running';
  if (input.inBackupWindow) return 'backup_window';
  return null;
}

function parseInstant(value: string, name: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`${name} is not a valid date`);
  return date;
}

function untilOf(startedAt: Date, now: Date, minutes: number, memory: DecideMemory): Date {
  const computed = startedAt.getTime() + minutes * MINUTE_MS;
  const last = memory.lastUntil;
  if (memory.certainSince === null || last === null) return new Date(computed);
  if (memory.lastMinutes !== minutes) {
    const floor = now.getTime() + MIN_REMAINING_AFTER_CHANGE_MS;
    return new Date(Math.max(computed, floor));
  }
  return new Date(Math.max(computed, last.getTime()));
}

// The rules run in this order and the first that applies decides (PRD DES-03 and DES-05): the
// server is only shut down when everything is certain. Throws on an invalid date; the caller
// treats that as a doubt.
export function decide(input: DecideInput, memory: DecideMemory): Decision {
  const { now, settings, players } = input;
  if (Number.isNaN(now.getTime())) throw new RangeError('now is not a valid date');

  if (!settings.enabled) return restart({ phase: 'off' });
  if (input.serverStatus === 'offline') return suspend('controller_unreachable', now, memory);
  if (input.serverStatus === 'problem') return suspend('server_problem', now, memory);
  if (input.serverStatus !== 'on') return restart({ phase: 'idle' });

  const reason = suspendReason(input);
  if (reason) return suspend(reason, now, memory);
  if (players.certainty === 'unknown') return suspend('players_unknown', now, memory);
  if (players.players.length > 0) return restart({ phase: 'paused' });

  const certainSince = memory.certainSince ?? now;
  const emptySince = players.emptySince
    ? parseInstant(players.emptySince, 'emptySince')
    : certainSince;
  const startedAt = emptySince.getTime() > certainSince.getTime() ? emptySince : certainSince;
  const until = untilOf(startedAt, now, settings.minutes, memory);

  return {
    status: {
      phase: 'counting',
      startedAt: startedAt.toISOString(),
      until: until.toISOString(),
    },
    memory: { certainSince, lastUntil: until, lastMinutes: settings.minutes, suspension: null },
    shutdown: now.getTime() >= until.getTime(),
  };
}
