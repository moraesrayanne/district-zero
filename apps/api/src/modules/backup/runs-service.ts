import { BACKUP_RUNS_MAX, type BackupRun, type BackupsResponse } from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { lastClosedWindow } from './brasilia-time';
import { type BackupService } from './service';
import { type HistoryReader } from './history-reader';
import { type HistoryRun } from './history-file';
import { type BackupStatus } from './status';

export const RUNS_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export interface BackupRunsService {
  list(): Promise<BackupsResponse>;
}

export interface BackupRunsServiceDeps {
  history: HistoryReader;
  backup: Pick<BackupService, 'getStatus'>;
  clock: Clock;
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

function fromHistory(run: HistoryRun): BackupRun {
  return {
    startedAt: run.startedAt.toISOString(),
    status: run.status,
    finishedAt: run.finishedAt.toISOString(),
    reason: run.status === 'failure' ? (run.reason ?? 'unknown') : null,
    sizeBytes: run.sizeBytes ?? null,
    origin: run.origin,
    removed: run.removed,
  };
}

// The run the result file talks about, told the way the alert tells it: the state of the backup
// decides, so the list and the alert of the Painel never contradict each other.
function fromStatus(status: BackupStatus): BackupRun | null {
  const { lastRun } = status;
  if (!lastRun) return null;
  const base = {
    startedAt: lastRun.startedAt.toISOString(),
    finishedAt: iso(lastRun.finishedAt),
    sizeBytes: null,
    origin: 'scheduled',
    removed: false,
  } as const;
  const stuck = lastRun.status === 'running' && status.state !== 'running';
  if (stuck) {
    return {
      ...base,
      status: 'failure',
      reason: status.state === 'failed' ? (status.reason ?? 'interrupted') : 'interrupted',
    };
  }
  if (lastRun.status === 'failure') {
    return { ...base, status: 'failure', reason: lastRun.reason ?? 'unknown' };
  }
  return { ...base, status: lastRun.status, reason: null };
}

function missedRun(status: BackupStatus, now: Date): BackupRun | null {
  if (status.state !== 'missed') return null;
  return {
    startedAt: lastClosedWindow(now).start.toISOString(),
    status: 'missed',
    finishedAt: null,
    reason: 'missed',
    sizeBytes: null,
    origin: 'scheduled',
    removed: false,
  };
}

export function createBackupRunsService({
  history,
  backup,
  clock,
}: BackupRunsServiceDeps): BackupRunsService {
  return {
    async list() {
      const now = clock.now();
      const [status, read] = await Promise.all([backup.getStatus(), history.read()]);

      // The history wins for a run both sources know: it also has the size and the origin.
      const byStart = new Map<string, BackupRun>();
      const current = fromStatus(status);
      if (current) byStart.set(current.startedAt, current);
      if (read.kind === 'read') {
        for (const run of read.runs) byStart.set(run.startedAt.toISOString(), fromHistory(run));
      }
      const missed = missedRun(status, now);
      if (missed) byStart.set(missed.startedAt, missed);

      const since = now.getTime() - RUNS_WINDOW_MS;
      const runs = [...byStart.values()]
        .filter((run) => new Date(run.startedAt).getTime() >= since)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .slice(0, BACKUP_RUNS_MAX);

      return { runs, serverNow: now.toISOString(), historyAvailable: read.kind === 'read' };
    },
  };
}
