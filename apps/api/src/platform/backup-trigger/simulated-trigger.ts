import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../core/errors/app-error';
import { type WriteGuard } from '../../core/write-guard';
import { parseResultFile } from '../../modules/backup/result-file';
import { type BackupTrigger } from '../../modules/backup/ports';
import { type Clock } from '../clock';
import { type Logger } from '../logger';

export const SIMULATED_BACKUP_MS = 4000;
const RESULT_FILE_NAME = 'backup-result.json';

export interface SimulatedBackupTriggerDeps {
  runDir: string;
  writeGuard: WriteGuard;
  clock: Clock;
  logger: Pick<Logger, 'warn'>;
  // Runs the task after `ms`; replaced in tests to drive the end of the backup by hand.
  schedule?: (task: () => Promise<void>, ms: number) => void;
}

const instant = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

const defaultSchedule: NonNullable<SimulatedBackupTriggerDeps['schedule']> = (task, ms) => {
  setTimeout(() => void task(), ms).unref();
};

// For the simulated environment (ADR-0010), where no server picks the request up: the request
// itself plays the backup, writing the result file the script would write: `running` now and
// `success` a few seconds later. It leaves no request behind, so it is never "pending".
export function createSimulatedBackupTrigger(deps: SimulatedBackupTriggerDeps): BackupTrigger {
  const { runDir, writeGuard, clock, logger, schedule = defaultSchedule } = deps;
  const resultPath = path.join(runDir, RESULT_FILE_NAME);

  async function lastRun() {
    try {
      const parsed = parseResultFile(await fs.readFile(resultPath, 'utf8'));
      return parsed.ok ? parsed.file : null;
    } catch {
      return null;
    }
  }

  // The script writes the result the same way: a temporary file, then a rename.
  async function writeResult(body: object) {
    const temp = `${resultPath}.tmp-${randomBytes(6).toString('hex')}`;
    try {
      await fs.writeFile(temp, `${JSON.stringify(body, null, 2)}\n`);
      await fs.rename(temp, resultPath);
    } catch {
      await fs.rm(temp, { force: true });
      logger.warn({}, 'the simulated backup result could not be written');
      throw new AppError('FILE_WRITE_FAILED', 'The backup result could not be written');
    }
  }

  return {
    async request() {
      writeGuard.assertWritable();
      const previous = await lastRun();
      if (previous?.status === 'running') return;

      const startedAt = clock.now();
      const lastSuccessAt = previous?.lastSuccessAt ? instant(previous.lastSuccessAt) : null;
      await writeResult({
        version: 1,
        status: 'running',
        startedAt: instant(startedAt),
        lastSuccessAt,
      });

      schedule(async () => {
        const finishedAt = clock.now();
        await writeResult({
          version: 1,
          status: 'success',
          startedAt: instant(startedAt),
          finishedAt: instant(finishedAt),
          snapshotId: randomBytes(4).toString('hex'),
          lastSuccessAt: instant(finishedAt),
        });
      }, SIMULATED_BACKUP_MS);
    },

    pending: () => Promise.resolve(null),

    cancelStale: () => Promise.resolve(),
  };
}
