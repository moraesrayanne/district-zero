import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../core/errors/app-error';
import { type WriteGuard } from '../../core/write-guard';
import { type BackupTrigger } from '../../modules/backup/ports';
import { type Clock } from '../clock';
import { type Logger } from '../logger';
import {
  REQUEST_FILE_CONTENT,
  REQUEST_FILE_MODE,
  REQUEST_FILE_NAME,
  REQUEST_STALE_MS,
} from './request-file';

export interface FileBackupTriggerDeps {
  runDir: string;
  writeGuard: WriteGuard;
  clock: Clock;
  logger: Pick<Logger, 'warn'>;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

export function createFileBackupTrigger(deps: FileBackupTriggerDeps): BackupTrigger {
  const { runDir, writeGuard, clock, logger } = deps;
  const requestPath = path.join(runDir, REQUEST_FILE_NAME);

  // lstat: whatever sits at the path counts as waiting, a link included, and is never followed.
  async function modifiedAt(): Promise<Date | null> {
    try {
      return (await fs.lstat(requestPath)).mtime;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  return {
    async request() {
      writeGuard.assertWritable();
      const temp = path.join(runDir, `${REQUEST_FILE_NAME}.tmp-${randomBytes(6).toString('hex')}`);
      try {
        await fs.writeFile(temp, REQUEST_FILE_CONTENT, { flag: 'wx', mode: REQUEST_FILE_MODE });
        // link() fails when the request already exists, and the file shows up whole or not at all.
        await fs.link(temp, requestPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return;
        logger.warn({ code: (error as NodeJS.ErrnoException).code }, 'backup request not written');
        throw new AppError('FILE_WRITE_FAILED', 'The backup request could not be written');
      } finally {
        await fs.rm(temp, { force: true });
      }
    },

    pending: modifiedAt,

    async cancelStale() {
      writeGuard.assertWritable();
      const since = await modifiedAt();
      if (!since || clock.now().getTime() - since.getTime() <= REQUEST_STALE_MS) return;
      // Only a plain file: anything else is for the wrapper to move away.
      if (!(await fs.lstat(requestPath)).isFile()) return;
      await fs.rm(requestPath, { force: true });
      logger.warn({}, 'a backup request nobody picked up was removed');
    },
  };
}
