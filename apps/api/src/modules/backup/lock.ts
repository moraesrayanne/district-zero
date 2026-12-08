// Lock shared with the daily backup script (ADR-0003, option D): a directory made with mkdir,
// which is atomic, inside the shared run/ folder. Protocol in docs/runbook/backup-lock.md.
import { randomBytes } from 'node:crypto';
import { type Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../core/errors/app-error';
import { type WriteGuard } from '../../core/write-guard';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { type ActivityService } from '../activity';
import { parseOwnerFile, serializeOwnerFile, type LockOwner, type OwnerFile } from './lock-file';

export const LOCK_DIR_NAME = 'backup.lock';
export const STALE_DIR_PREFIX = 'backup.lock.stale-';
export const HEARTBEAT_INTERVAL_MS = 60_000;
export const DASHBOARD_STALE_SECONDS = 5 * 60;
// Final value comes from the real duration in backup.log (issue #102).
export const BACKUP_STALE_SECONDS = 4 * 60 * 60;

export type BackupLockPurpose = 'start' | 'stop' | 'restart' | 'recover' | 'write';

export type BackupLockStatus =
  { held: false } | { held: true; owner: LockOwner; since: Date; stale: boolean };

export interface BackupLock {
  // Read from the disk on every call; nothing is cached.
  status(): Promise<BackupLockStatus>;
  // Returns the token that release() needs. Throws WRITES_BLOCKED, BACKUP_RUNNING (the backup,
  // or any lock still alive) or CONFLICT (a lock of another dashboard operation still alive).
  acquire(purpose: BackupLockPurpose): Promise<string>;
  // Only removes the lock when the token in the file is the same: never the script's lock.
  // true when it removed the lock.
  release(token: string): Promise<boolean>;
  // After a restart of the API: takes over the heartbeat of a lock this dashboard took before,
  // when the token in the file is still the same. false when the lock is gone or is another's.
  resume(token: string): Promise<boolean>;
  // Releases a dashboard lock whose token is not in `keep` (no running operation owns it). Never
  // touches the backup script's lock. true when it removed the lock.
  releaseOrphan(keep: readonly string[]): Promise<boolean>;
}

// Calls the task every `ms` until the returned function is called. A port so tests can drive the
// heartbeat by hand.
export type Repeater = (task: () => Promise<void>, ms: number) => () => void;

export interface BackupLockDeps {
  runDir: string;
  writeGuard: WriteGuard;
  clock: Clock;
  logger: Pick<Logger, 'info' | 'warn'>;
  activity: Pick<ActivityService, 'record'>;
  repeat?: Repeater;
}

interface Observed {
  owner: LockOwner;
  since: number;
  stale: boolean;
}

// Takings in the same process run one after the other. The rename that recovers an abandoned lock
// cannot tell the old directory from a new one that took its place, so two competitors inside
// the API could move each other's fresh lock. The script never renames, and the API is a single
// instance (ADR-0002), so this closes the only race there is.
const queues = new Map<string, Promise<unknown>>();

function serialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

const repeatWithTimer: Repeater = (task, ms) => {
  const timer = setInterval(() => void task(), ms);
  timer.unref();
  return () => clearInterval(timer);
};

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

export function createBackupLock(deps: BackupLockDeps): BackupLock {
  const { runDir, writeGuard, clock, logger, activity } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  const lockDir = path.join(runDir, LOCK_DIR_NAME);
  const ownerPath = path.join(lockDir, 'owner');
  const heartbeats = new Map<string, () => void>();

  const nowSeconds = () => Math.floor(clock.now().getTime() / 1000);

  async function readOwnerFile(): Promise<OwnerFile | null> {
    try {
      return parseOwnerFile(await fs.readFile(ownerPath, 'utf8'));
    } catch {
      return null;
    }
  }

  async function writeOwnerFile(file: OwnerFile): Promise<void> {
    // Written aside and renamed, so the script never reads half a file.
    const temporary = path.join(lockDir, `owner.tmp-${randomBytes(4).toString('hex')}`);
    await fs.writeFile(temporary, serializeOwnerFile(file), { flag: 'wx' });
    try {
      await fs.rename(temporary, ownerPath);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
  }

  // null when there is no lock.
  async function observe(): Promise<Observed | null> {
    let directory: Stats;
    try {
      directory = await fs.stat(lockDir);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null;
      throw error;
    }

    const file = await readOwnerFile();
    const now = nowSeconds();

    if (!file) {
      const since = Math.floor(directory.mtimeMs / 1000);
      return { owner: 'backup', since, stale: now - since > BACKUP_STALE_SECONDS };
    }
    if (file.owner === 'backup') {
      const stale = now - file.acquiredAt > BACKUP_STALE_SECONDS;
      return { owner: 'backup', since: file.acquiredAt, stale };
    }
    const lastSign = file.heartbeatAt ?? file.acquiredAt;
    const stale = now - lastSign > DASHBOARD_STALE_SECONDS;
    return { owner: 'dashboard', since: file.acquiredAt, stale };
  }

  function refusal(observed: Observed): AppError {
    const since = new Date(observed.since * 1000).toISOString();
    if (observed.owner === 'backup') {
      return new AppError('BACKUP_RUNNING', 'The daily backup is running', { details: { since } });
    }
    return new AppError('CONFLICT', 'The backup lock is held by another operation', {
      details: { since },
    });
  }

  // Takes the abandoned lock away by renaming it (atomic: of two competitors only one wins).
  // Nothing happens when the lock is already gone.
  async function recover(observed: Observed): Promise<void> {
    const leftover = path.join(
      runDir,
      `${STALE_DIR_PREFIX}${nowSeconds()}-${randomBytes(3).toString('hex')}`,
    );

    try {
      await fs.rename(lockDir, leftover);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return;
      // Usually the script made it as another user. Keep blocking, and do not insist.
      logger.warn(
        { code: errorCode(error), owner: observed.owner },
        'could not recover the abandoned backup lock; keeping it',
      );
      throw refusal(observed);
    }

    const since = new Date(observed.since * 1000).toISOString();
    logger.info({ owner: observed.owner, since }, 'recovered an abandoned backup lock');
    await fs.rm(leftover, { recursive: true, force: true }).catch((error: unknown) => {
      logger.warn({ code: errorCode(error) }, 'could not delete the leftover of the backup lock');
    });
    await activity.record({
      actor: 'system',
      action: 'backup.lock_recovered',
      details: { owner: observed.owner, since },
    });
  }

  function startHeartbeat(token: string): void {
    const stop = repeat(async () => {
      const file = await readOwnerFile();
      if (file?.token !== token) {
        logger.warn({}, 'the backup lock is no longer ours; the heartbeat stopped');
        heartbeats.get(token)?.();
        heartbeats.delete(token);
        return;
      }
      try {
        await writeOwnerFile({ ...file, heartbeatAt: nowSeconds() });
      } catch (error) {
        logger.warn({ code: errorCode(error) }, 'could not refresh the backup lock heartbeat');
      }
    }, HEARTBEAT_INTERVAL_MS);
    heartbeats.set(token, stop);
  }

  async function create(purpose: BackupLockPurpose): Promise<string | null> {
    try {
      await fs.mkdir(lockDir);
    } catch (error) {
      if (errorCode(error) === 'EEXIST') return null;
      throw error;
    }

    const token = randomBytes(16).toString('hex');
    const now = nowSeconds();
    try {
      await writeOwnerFile({
        owner: 'dashboard',
        token,
        purpose,
        acquiredAt: now,
        heartbeatAt: now,
      });
    } catch (error) {
      await fs.rm(lockDir, { recursive: true, force: true });
      throw error;
    }
    return token;
  }

  async function release(token: string): Promise<boolean> {
    const file = await readOwnerFile();
    if (!file || file.token !== token) return false;

    heartbeats.get(token)?.();
    heartbeats.delete(token);
    await fs.rm(ownerPath, { force: true });
    await fs.rm(lockDir, { recursive: true, force: true });
    return true;
  }

  return {
    async status() {
      const observed = await observe();
      if (!observed) return { held: false };
      return {
        held: true,
        owner: observed.owner,
        since: new Date(observed.since * 1000),
        stale: observed.stale,
      };
    },

    async acquire(purpose) {
      writeGuard.assertWritable();

      return serialized(lockDir, async () => {
        // A few rounds cover the lock that vanished (released, or recovered by someone else)
        // between the mkdir that failed and the read.
        for (let round = 0; round < 3; round++) {
          const token = await create(purpose);
          if (token) {
            startHeartbeat(token);
            return token;
          }

          const observed = await observe();
          if (!observed) continue;
          if (!observed.stale) throw refusal(observed);
          await recover(observed);
        }
        throw new AppError('BACKUP_RUNNING', 'The backup lock could not be taken');
      });
    },

    release,

    async resume(token) {
      const file = await readOwnerFile();
      if (file?.owner !== 'dashboard' || file.token !== token) return false;
      if (!heartbeats.has(token)) startHeartbeat(token);
      return true;
    },

    async releaseOrphan(keep) {
      const file = await readOwnerFile();
      if (file?.owner !== 'dashboard' || file.token === undefined) return false;
      if (keep.includes(file.token)) return false;
      return release(file.token);
    },
  };
}
