import { lastClosedWindow } from './brasilia-time';
import { LOCK_WAIT_GRACE_MS } from './constants';
import { type FILE_FAILURE_REASONS, type ResultFile } from './result-file';

export type BackupState = 'ok' | 'running' | 'failed' | 'missed' | 'unknown';

export type BackupReason =
  (typeof FILE_FAILURE_REASONS)[number] | 'interrupted' | 'invalid_result' | 'missed';

export interface LastRun {
  startedAt: Date;
  finishedAt: Date | null;
  status: 'running' | 'success' | 'failure';
  reason: BackupReason | null;
}

export interface BackupStatus {
  state: BackupState;
  // Why it is `failed` or `missed`.
  reason: BackupReason | null;
  lastRun: LastRun | null;
  lastSuccessAt: Date | null;
  // Identifies the occurrence that "mark as seen" refers to (#104): `run:<startedAt>`,
  // `missed:<YYYY-MM-DD>` or `invalid:<modified at>`. null when there is nothing to point at.
  occurrenceKey: string | null;
}

// What the reader found in run/.
export type ResultRead =
  | { kind: 'missing' }
  // `modifiedAt` tells one broken file from the next one.
  | { kind: 'invalid'; modifiedAt: Date }
  | { kind: 'file'; file: ResultFile };

export interface StatusInput {
  read: ResultRead;
  // The lock of run/ is alive and belongs to the backup script (the same signal that blocks the
  // operations of the dashboard).
  lockHeldByBackup: boolean;
  now: Date;
}

const runKey = (file: ResultFile) => `run:${file.startedAt.toISOString()}`;

function lastRunOf(file: ResultFile, reason: BackupReason | null): LastRun {
  return {
    startedAt: file.startedAt,
    finishedAt: file.finishedAt ?? null,
    status: file.status,
    reason,
  };
}

function successOf(file: ResultFile): Date | null {
  const own = file.status === 'success' ? (file.finishedAt ?? null) : null;
  if (own === null) return file.lastSuccessAt;
  return file.lastSuccessAt !== null && file.lastSuccessAt > own ? file.lastSuccessAt : own;
}

// Pure: the state of the backup from what is on disk, the lock and the clock.
export function computeBackupStatus({ read, lockHeldByBackup, now }: StatusInput): BackupStatus {
  if (read.kind === 'missing') {
    return {
      state: 'unknown',
      reason: null,
      lastRun: null,
      lastSuccessAt: null,
      occurrenceKey: null,
    };
  }
  if (read.kind === 'invalid') {
    return {
      state: 'failed',
      reason: 'invalid_result',
      lastRun: null,
      lastSuccessAt: null,
      occurrenceKey: `invalid:${read.modifiedAt.toISOString()}`,
    };
  }

  const { file } = read;
  const lastSuccessAt = successOf(file);
  const key = runKey(file);

  if (lockHeldByBackup) {
    return {
      state: 'running',
      reason: null,
      lastRun: lastRunOf(file, null),
      lastSuccessAt,
      occurrenceKey: file.status === 'running' ? key : null,
    };
  }

  const window = lastClosedWindow(now);
  if (file.startedAt < window.start) {
    return {
      state: 'missed',
      reason: 'missed',
      lastRun: lastRunOf(file, file.status === 'failure' ? (file.reason ?? 'unknown') : null),
      lastSuccessAt,
      occurrenceKey: `missed:${window.date}`,
    };
  }

  if (file.status === 'running') {
    const waiting = now.getTime() - file.startedAt.getTime() <= LOCK_WAIT_GRACE_MS;
    return {
      state: waiting ? 'running' : 'failed',
      reason: waiting ? null : 'interrupted',
      lastRun: lastRunOf(file, waiting ? null : 'interrupted'),
      lastSuccessAt,
      occurrenceKey: key,
    };
  }

  if (file.status === 'failure') {
    const reason = file.reason ?? 'unknown';
    return {
      state: 'failed',
      reason,
      lastRun: lastRunOf(file, reason),
      lastSuccessAt,
      occurrenceKey: key,
    };
  }

  return {
    state: 'ok',
    reason: null,
    lastRun: lastRunOf(file, null),
    lastSuccessAt,
    occurrenceKey: key,
  };
}
