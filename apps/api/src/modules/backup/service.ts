import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { type ActivityService } from '../activity';
import { FUTURE_TOLERANCE_MS, POLL_INTERVAL_MS, RECENT_BACKUP_MS } from './constants';
import { type BackupLock } from './lock';
import { type ResultReader } from './reader';
import { type BackupRunStatus, type BackupRunsRepository } from './repository';
import {
  computeBackupStatus,
  type BackupState,
  type BackupStatus,
  type ResultRead,
} from './status';

export interface BackupService {
  // Fresh from the disk, the lock and the clock; it does not wait for the next cycle.
  getStatus(): Promise<BackupStatus>;
  // `unknown` (no result file) counts as no recent backup.
  hasRecentBackup(): Promise<{ recent: boolean; lastSuccessAt: Date | null }>;
  // Called when the state, the occurrence or the last success changes. Returns the unsubscribe.
  onChange(listener: (status: BackupStatus) => void): () => void;
  // One reading cycle (also what the timer does). A call made while another is under way waits for it.
  refresh(): Promise<void>;
  start(): Promise<void>;
  stop(): void;
}

export interface BackupServiceDeps {
  reader: ResultReader;
  lock: Pick<BackupLock, 'status'>;
  repository: BackupRunsRepository;
  activity: Pick<ActivityService, 'record'>;
  clock: Clock;
  logger: Pick<Logger, 'warn' | 'error'>;
  repeat?: Repeater;
}

const STORED: Record<BackupState, BackupRunStatus | null> = {
  ok: 'ok',
  running: 'running',
  failed: 'failed',
  missed: 'missed',
  unknown: null,
};

const signatureOf = (status: BackupStatus) =>
  [status.state, status.reason, status.occurrenceKey, status.lastSuccessAt?.getTime()].join('|');

export function createBackupService(deps: BackupServiceDeps): BackupService {
  const { reader, lock, repository, activity, clock, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  const listeners = new Set<(status: BackupStatus) => void>();
  let lastSignature: string | null = null;
  let warnedFuture: string | null = null;
  let running: Promise<void> | null = null;
  let stopTimer: (() => void) | null = null;

  // The same signal that blocks the operations of the dashboard, so the two never disagree. A lock
  // the script left behind (stale) is not a backup running.
  async function backupHoldsLock() {
    const held = await lock.status();
    return held.held && held.owner === 'backup' && !held.stale;
  }

  async function evaluate(): Promise<{ status: BackupStatus; read: ResultRead }> {
    const [read, lockHeldByBackup, stored] = await Promise.all([
      reader.read(),
      backupHoldsLock(),
      repository.lastSuccessAt(),
    ]);
    const status = computeBackupStatus({ read, lockHeldByBackup, now: clock.now() });
    const latest = [status.lastSuccessAt, stored]
      .filter((date): date is Date => date !== null)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    return { status: { ...status, lastSuccessAt: latest ?? null }, read };
  }

  function warnAboutFuture(read: ResultRead) {
    if (read.kind !== 'file') return;
    const limit = clock.now().getTime() + FUTURE_TOLERANCE_MS;
    const dates = [read.file.startedAt, read.file.finishedAt, read.file.lastSuccessAt];
    const ahead = dates.some(
      (date) => date !== undefined && date !== null && date.getTime() > limit,
    );
    const key = read.file.startedAt.toISOString();
    if (!ahead) {
      warnedFuture = null;
      return;
    }
    if (warnedFuture === key) return;
    warnedFuture = key;
    logger.warn(
      { startedAt: key },
      'the backup result file has a date in the future (clock of the VPS?)',
    );
  }

  async function observe(status: BackupStatus) {
    const stored = STORED[status.state];
    if (stored === null || status.occurrenceKey === null) return;
    const now = clock.now();
    const { previous } = await repository.upsert({
      key: status.occurrenceKey,
      status: stored,
      reason: status.reason,
      startedAt: status.lastRun?.startedAt ?? null,
      finishedAt: status.lastRun?.finishedAt ?? null,
      observedAt: now,
    });
    const bad = (value: BackupRunStatus | null) => value === 'failed' || value === 'missed';
    if (!bad(stored) || bad(previous)) return;
    await activity.record({
      actor: 'system',
      action: 'backup.failed',
      details: { reason: status.reason ?? 'unknown', key: status.occurrenceKey },
    });
  }

  async function cycle() {
    const { status, read } = await evaluate();
    warnAboutFuture(read);
    await observe(status);
    const signature = signatureOf(status);
    if (signature === lastSignature) return;
    lastSignature = signature;
    for (const listener of listeners) {
      try {
        listener(status);
      } catch (error) {
        logger.error({ err: error }, 'a listener of the backup status failed');
      }
    }
  }

  function refresh() {
    running ??= cycle()
      .catch((error: unknown) => {
        logger.error({ err: error }, 'could not read the result of the backup');
      })
      .finally(() => {
        running = null;
      });
    return running;
  }

  return {
    async getStatus() {
      return (await evaluate()).status;
    },

    async hasRecentBackup() {
      const { status } = await evaluate();
      const last = status.lastSuccessAt;
      return {
        recent: last !== null && clock.now().getTime() - last.getTime() <= RECENT_BACKUP_MS,
        lastSuccessAt: last,
      };
    },

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    refresh,

    async start() {
      await refresh();
      stopTimer = repeat(refresh, POLL_INTERVAL_MS);
    },

    stop() {
      stopTimer?.();
      stopTimer = null;
    },
  };
}
