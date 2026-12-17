import fs from 'node:fs/promises';
import path from 'node:path';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { FUTURE_TOLERANCE_MS, HISTORY_FILE_NAME, MAX_HISTORY_FILE_BYTES } from './constants';
import { parseHistoryFile, type HistoryRun } from './history-file';

export type HistoryRead =
  // The script does not write the history yet (or nothing ran since it started to).
  | { kind: 'missing' }
  // A link, a file that is too big, or a disk error: the content is not trusted.
  | { kind: 'unreadable' }
  | { kind: 'read'; runs: HistoryRun[]; ignored: number };

export interface HistoryReader {
  // Reads run/backup-history.jsonl. It only reads the file again when its size or modification
  // time changed since the last call, so the warning about refused lines comes once per change.
  read(): Promise<HistoryRead>;
}

export interface HistoryReaderDeps {
  runDir: string;
  clock: Clock;
  logger: Pick<Logger, 'warn'>;
}

export function createHistoryReader({ runDir, clock, logger }: HistoryReaderDeps): HistoryReader {
  const filePath = path.join(runDir, HISTORY_FILE_NAME);
  let cached: { signature: string; read: HistoryRead } | null = null;

  return {
    async read() {
      let stat;
      try {
        stat = await fs.lstat(filePath);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          cached = null;
          return { kind: 'missing' };
        }
        logger.warn({ err: error }, 'could not look at the backup history file');
        return { kind: 'unreadable' };
      }

      const signature = `${stat.size}:${Math.trunc(stat.mtimeMs)}:${stat.ino}`;
      if (cached?.signature === signature) return cached.read;

      let read: HistoryRead;
      if (!stat.isFile()) {
        logger.warn({ problems: ['it is not a regular file'] }, 'the backup history was refused');
        read = { kind: 'unreadable' };
      } else if (stat.size > MAX_HISTORY_FILE_BYTES) {
        logger.warn(
          { problems: [`it is bigger than ${MAX_HISTORY_FILE_BYTES} bytes`] },
          'the backup history was refused',
        );
        read = { kind: 'unreadable' };
      } else {
        try {
          const text = await fs.readFile(filePath, 'utf8');
          const latestStart = new Date(clock.now().getTime() + FUTURE_TOLERANCE_MS);
          const { runs, ignored } = parseHistoryFile(text, { latestStart });
          if (ignored > 0) logger.warn({ ignored }, 'lines of the backup history were refused');
          read = { kind: 'read', runs, ignored };
        } catch (error) {
          logger.warn({ err: error }, 'could not read the backup history file');
          return { kind: 'unreadable' };
        }
      }
      cached = { signature, read };
      return read;
    },
  };
}
