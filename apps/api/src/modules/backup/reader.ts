import fs from 'node:fs/promises';
import path from 'node:path';
import { type Logger } from '../../platform/logger';
import { MAX_RESULT_FILE_BYTES, RESULT_FILE_NAME } from './constants';
import { parseResultFile } from './result-file';
import { type ResultRead } from './status';

export interface ResultReader {
  // Reads run/backup-result.json. It only reads the file again when its size or modification time
  // changed since the last call; anything else (a link, a big file, bad content) is `invalid`.
  read(): Promise<ResultRead>;
}

export interface ResultReaderDeps {
  runDir: string;
  logger: Pick<Logger, 'warn'>;
}

export function createResultReader({ runDir, logger }: ResultReaderDeps): ResultReader {
  const filePath = path.join(runDir, RESULT_FILE_NAME);
  let cached: { signature: string; read: ResultRead } | null = null;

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
        logger.warn({ err: error }, 'could not look at the backup result file');
        return { kind: 'invalid', modifiedAt: new Date(0) };
      }

      const signature = `${stat.size}:${Math.trunc(stat.mtimeMs)}:${stat.ino}`;
      if (cached?.signature === signature) return cached.read;

      const invalid = (why: string): ResultRead => {
        logger.warn({ problems: [why] }, 'the backup result file was refused');
        return { kind: 'invalid', modifiedAt: stat.mtime };
      };
      let read: ResultRead;
      if (!stat.isFile()) {
        read = invalid('it is not a regular file');
      } else if (stat.size > MAX_RESULT_FILE_BYTES) {
        read = invalid(`it is bigger than ${MAX_RESULT_FILE_BYTES} bytes`);
      } else {
        const parsed = parseResultFile(await fs.readFile(filePath, 'utf8'));
        if (parsed.ok) {
          read = { kind: 'file', file: parsed.file };
        } else {
          logger.warn({ problems: parsed.problems }, 'the backup result file was refused');
          read = { kind: 'invalid', modifiedAt: stat.mtime };
        }
      }
      cached = { signature, read };
      return read;
    },
  };
}
