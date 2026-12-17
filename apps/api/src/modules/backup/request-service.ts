import { type BackupRequestResponse, type PendingBackupRequest } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type WriteGuard } from '../../core/write-guard';
import { REQUEST_STALE_MS } from '../../platform/backup-trigger/request-file';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { repeatWithTimer, type Repeater } from '../../platform/scheduler';
import { type ActivityService } from '../activity';
import { type BackupService } from './service';
import {
  DEFAULT_MIN_INTERVAL_MS,
  LAST_REQUEST_KEY,
  MIN_INTERVAL_KEY,
  POLL_INTERVAL_MS,
} from './constants';
import { type BackupTrigger, type RequestSettings } from './ports';

export interface RequestAuthor {
  id: number;
  ip?: string;
}

// What the screen needs to tell the button apart: the request waiting and when the next one may
// be made.
export interface RequestOverview {
  request: PendingBackupRequest | null;
  nextRequestAt: Date | null;
  // The start of the run that came from the request, to tell it apart from the daily one.
  manualStartedAt: Date | null;
}

export interface BackupRequestService {
  // Throws WRITES_BLOCKED, SERVER_BUSY, BACKUP_RUNNING, BACKUP_ALREADY_REQUESTED,
  // INVALID_SERVER_STATE, BACKUP_TOO_SOON or FILE_WRITE_FAILED, without leaving anything behind.
  request(author: RequestAuthor): Promise<BackupRequestResponse>;
  overview(): Promise<RequestOverview>;
  // A request the server did not pick up yet: while it lasts the server must not be started.
  hasPending(): Promise<boolean>;
  // One tracking cycle (also what the timer does).
  refresh(): Promise<void>;
  start(): Promise<void>;
  stop(): void;
}

export interface BackupRequestServiceDeps {
  trigger: BackupTrigger;
  settings: RequestSettings;
  backup: Pick<BackupService, 'getStatus' | 'refresh' | 'onChange'>;
  supervisor: { state(): { status: string } };
  executor: { currentOperation(): unknown };
  writeGuard: Pick<WriteGuard, 'assertWritable'>;
  activity: Pick<ActivityService, 'record'>;
  clock: Clock;
  logger: Pick<Logger, 'warn' | 'error'>;
  repeat?: Repeater;
}

type RequestState = 'pending' | 'started' | 'closed' | 'expired';

interface RequestRecord {
  requestedAt: string;
  by: number;
  state: RequestState;
  // The `startedAt` of the run the request led to.
  startedAt?: string;
}

const STATES: readonly string[] = ['pending', 'started', 'closed', 'expired'];

function parseRecord(text: string | null): RequestRecord | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null) return null;
    const { requestedAt, by, state, startedAt } = value as Record<string, unknown>;
    if (typeof requestedAt !== 'string' || Number.isNaN(Date.parse(requestedAt))) return null;
    if (typeof by !== 'number' || typeof state !== 'string' || !STATES.includes(state)) return null;
    return {
      requestedAt,
      by,
      state: state as RequestState,
      ...(typeof startedAt === 'string' && { startedAt }),
    };
  } catch {
    return null;
  }
}

// The file is written a moment after the record, and the trigger counts its age from the file.
const EXPIRY_GRACE_MS = 60_000;

// The file of the script has no milliseconds: a run started in the same second counts as after.
const sinceSecond = (iso: string) => Math.floor(Date.parse(iso) / 1000) * 1000;

function parseInterval(text: string | null): number {
  const minutes = text === null ? Number.NaN : Number(JSON.parse(text));
  return Number.isInteger(minutes) && minutes > 0 ? minutes * 60_000 : DEFAULT_MIN_INTERVAL_MS;
}

export function createBackupRequestService(deps: BackupRequestServiceDeps): BackupRequestService {
  const { trigger, settings, backup, supervisor, executor, writeGuard, activity, clock, logger } =
    deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  let stopTimer: (() => void) | null = null;
  let stopListening: (() => void) | null = null;
  let tracking: Promise<void> | null = null;

  async function minInterval(): Promise<number> {
    try {
      return parseInterval(await settings.read(MIN_INTERVAL_KEY));
    } catch {
      return DEFAULT_MIN_INTERVAL_MS;
    }
  }

  const readRecord = async () => parseRecord(await settings.read(LAST_REQUEST_KEY));

  // Moves the record from `from` to `next` only if it is still in `from`: of two cycles at the same
  // time, only one wins and records the activity.
  async function move(from: RequestState, next: Partial<RequestRecord> & { state: RequestState }) {
    const { previous, current } = await settings.change(LAST_REQUEST_KEY, (text) => {
      const record = parseRecord(text);
      if (record?.state !== from) return null;
      return JSON.stringify({ ...record, ...next });
    });
    return previous !== current;
  }

  function nextAllowed(record: RequestRecord | null, interval: number): Date | null {
    if (!record || record.state === 'expired') return null;
    const at = new Date(Date.parse(record.requestedAt) + interval);
    return at.getTime() > clock.now().getTime() ? at : null;
  }

  async function assertCanRequest() {
    writeGuard.assertWritable();
    if (executor.currentOperation() !== null) {
      throw new AppError('SERVER_BUSY', 'Another operation is running');
    }
    if ((await backup.getStatus()).state === 'running') {
      throw new AppError('BACKUP_RUNNING', 'A backup is running');
    }
    if ((await trigger.pending()) !== null) {
      throw new AppError('BACKUP_ALREADY_REQUESTED', 'A backup was already requested');
    }
    const { status } = supervisor.state();
    if (status !== 'off') {
      throw new AppError('INVALID_SERVER_STATE', 'The server must be off to make a backup', {
        details: { status },
      });
    }
  }

  async function expire(record: RequestRecord) {
    // Only a request nobody picked up in time; the trigger removes the file by its own clock.
    await trigger.cancelStale();
    if (!(await move('pending', { state: 'expired' }))) return;
    await activity.record({
      actor: 'system',
      action: 'backup.request_expired',
      details: { requestedAt: record.requestedAt, requestedBy: record.by },
    });
  }

  async function track() {
    const record = await readRecord();
    if (record?.state !== 'pending' && record?.state !== 'started') return;
    const status = await backup.getStatus();
    const run = status.lastRun;
    const fromRequest = run !== null && run.startedAt.getTime() >= sinceSecond(record.requestedAt);

    if (record.state === 'pending') {
      if (!fromRequest) {
        const age = clock.now().getTime() - Date.parse(record.requestedAt);
        if (age > REQUEST_STALE_MS + EXPIRY_GRACE_MS) await expire(record);
        return;
      }
      if (!(await move('pending', { state: 'started', startedAt: run.startedAt.toISOString() }))) {
        return;
      }
    }

    const startedAt = record.startedAt ?? run?.startedAt.toISOString();
    // A newer run replaced the one of the request before it was seen finished: nothing to tell.
    if (!run || run.startedAt.toISOString() !== startedAt) {
      await move('started', { state: 'closed' });
      return;
    }
    const interrupted = run.status === 'running' && status.state === 'failed';
    if (run.status === 'running' && !interrupted) return;
    if (!(await move('started', { state: 'closed' }))) return;
    const failed = interrupted || run.status === 'failure';
    await activity.record({
      actor: record.by,
      action: failed ? 'backup.request_failed' : 'backup.request_succeeded',
      details: failed
        ? { reason: run.reason ?? status.reason ?? 'unknown', startedAt }
        : { startedAt },
    });
  }

  function refresh() {
    tracking ??= track()
      .catch((error: unknown) => {
        logger.error({ err: error }, 'could not follow the backup request');
      })
      .finally(() => {
        tracking = null;
      });
    return tracking;
  }

  return {
    async request(author) {
      await assertCanRequest();
      const interval = await minInterval();
      const requestedAt = clock.now();
      const outcome: { refusal: AppError | null } = { refusal: null };
      const { current } = await settings.change(LAST_REQUEST_KEY, (text) => {
        const last = parseRecord(text);
        if (last?.state === 'pending') {
          outcome.refusal = new AppError(
            'BACKUP_ALREADY_REQUESTED',
            'A backup was already requested',
          );
          return null;
        }
        const allowedAt = nextAllowed(last, interval);
        if (allowedAt) {
          outcome.refusal = new AppError(
            'BACKUP_TOO_SOON',
            'A backup was requested a short while ago',
            {
              details: { availableAt: allowedAt.toISOString() },
            },
          );
          return null;
        }
        const record: RequestRecord = {
          requestedAt: requestedAt.toISOString(),
          by: author.id,
          state: 'pending',
        };
        return JSON.stringify(record);
      });
      if (outcome.refusal) throw outcome.refusal;

      try {
        await trigger.request();
      } catch (error) {
        // Nothing was left for the server: the request does not count against the interval.
        await settings.change(LAST_REQUEST_KEY, (text) =>
          text === current ? JSON.stringify({ ...parseRecord(text), state: 'expired' }) : null,
        );
        throw error;
      }
      await activity.record({
        actor: author.id,
        action: 'backup.requested',
        details: {},
        ...(author.ip !== undefined && { ip: author.ip }),
      });
      void backup.refresh();
      return { requestedAt: requestedAt.toISOString(), state: 'requested' };
    },

    async overview() {
      const [record, interval] = await Promise.all([readRecord(), minInterval()]);
      const pending = record?.state === 'pending' ? record : null;
      return {
        request: pending
          ? {
              requestedAt: pending.requestedAt,
              expiresAt: new Date(Date.parse(pending.requestedAt) + REQUEST_STALE_MS).toISOString(),
            }
          : null,
        nextRequestAt: nextAllowed(record, interval),
        manualStartedAt:
          record?.startedAt !== undefined && record.state !== 'pending'
            ? new Date(record.startedAt)
            : null,
      };
    },

    async hasPending() {
      return (await readRecord())?.state === 'pending';
    },

    refresh,

    async start() {
      await refresh();
      stopListening = backup.onChange(() => void refresh());
      stopTimer = repeat(refresh, POLL_INTERVAL_MS);
    },

    stop() {
      stopListening?.();
      stopListening = null;
      stopTimer?.();
      stopTimer = null;
    },
  };
}
