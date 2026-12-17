import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../core/errors/app-error';
import { type WriteGuard } from '../../core/write-guard';
import {
  type ConfigFileContent,
  type ConfigFileName,
  type FileCopy,
  type ServerFiles,
} from '../../modules/changes/ports';
import { type Clock } from '../clock';
import { type Logger } from '../logger';

export const KEPT_COPIES = 20;
export const COPIES_DIR = 'file-copies';
export const TEMPORARY_PREFIX = '.dz-tmp-';
const COPY_SUFFIX = '.bak';

export interface ServerFilesOptions {
  // DZ_SERVER_DIR: the only folder where anything is written.
  serverDir: string;
  // DZ_DATA_DIR: where the copies are kept.
  dataDir: string;
  serverName: string;
  writeGuard: WriteGuard;
  clock: Clock;
  logger: Pick<Logger, 'info' | 'warn'>;
  keepCopies?: number;
}

export interface ServerFilesAdapter extends ServerFiles {
  // Leftovers of a write that was interrupted: the next start deletes them. Returns how many.
  removeStaleTemporaries(): Promise<number>;
}

const sha256Of = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

// Compact UTC time with milliseconds: 20261209T143015123Z. The copies sort by name.
function stamp(date: Date): string {
  return date.toISOString().replace(/[-:.]/g, '');
}

async function removeQuietly(file: string): Promise<void> {
  try {
    await fs.rm(file, { force: true });
  } catch {
    // Nothing else to do: the error that matters is the one that is being thrown.
  }
}

// Only the logical name and the reason, never a path or what the file says.
const failed = (name: ConfigFileName, reason: string) =>
  new AppError('FILE_WRITE_FAILED', `The ${name} could not be written: ${reason}`);

export function createServerFiles(options: ServerFilesOptions): ServerFilesAdapter {
  const { serverDir, dataDir, serverName, writeGuard, clock, logger } = options;
  const keepCopies = options.keepCopies ?? KEPT_COPIES;

  // Nothing else is written: the list is closed on purpose.
  const fileNames: Record<ConfigFileName, string> = {
    serverIni: `${serverName}.ini`,
    sandboxVars: `${serverName}_SandboxVars.lua`,
  };
  const pathOf = (name: ConfigFileName) => path.join(serverDir, fileNames[name]);
  const copiesOf = (name: ConfigFileName) => path.join(dataDir, COPIES_DIR, name);

  // One write at a time, even if two are asked for together.
  let tail: Promise<unknown> = Promise.resolve();
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  }

  // Two copies in the same millisecond must still sort in the order they were made.
  let lastStamp = 0;
  function nextStamp(): { text: string; at: Date } {
    lastStamp = Math.max(clock.now().getTime(), lastStamp + 1);
    const at = new Date(lastStamp);
    return { text: stamp(at), at };
  }

  async function readBytes(name: ConfigFileName): Promise<{ bytes: Buffer; mode: number } | null> {
    const file = pathOf(name);
    try {
      const info = await fs.lstat(file);
      if (!info.isFile()) return null;
      return { bytes: await fs.readFile(file), mode: info.mode & 0o7777 };
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null;
      throw error;
    }
  }

  function decode(name: ConfigFileName, bytes: Buffer): string {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new AppError('INI_UNREADABLE', `The ${name} is not valid UTF-8`);
    }
  }

  async function readConfigFile(name: ConfigFileName): Promise<ConfigFileContent> {
    let found: Awaited<ReturnType<typeof readBytes>>;
    try {
      found = await readBytes(name);
    } catch {
      throw new AppError('INI_UNREADABLE', `The ${name} could not be read`);
    }
    if (!found) throw new AppError('INI_UNREADABLE', `The ${name} is not a file that can be read`);
    return { text: decode(name, found.bytes), sha256: sha256Of(found.bytes) };
  }

  // The copy is made before the file is touched: if it fails, nothing was written.
  async function writeCopy(name: ConfigFileName, bytes: Buffer): Promise<FileCopy> {
    const copyId = randomBytes(4).toString('hex');
    const folder = copiesOf(name);
    const { text: stampText, at } = nextStamp();
    try {
      await fs.mkdir(folder, { recursive: true, mode: 0o700 });
      const handle = await fs.open(
        path.join(folder, `${stampText}-${copyId}${COPY_SUFFIX}`),
        'wx',
        0o600,
      );
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
    } catch {
      throw failed(name, 'the copy of the current content failed');
    }
    return { copyId, createdAt: at };
  }

  async function pruneCopies(name: ConfigFileName): Promise<void> {
    try {
      const folder = copiesOf(name);
      const copies = (await fs.readdir(folder)).filter((file) => file.endsWith(COPY_SUFFIX)).sort();
      const old = copies.slice(0, Math.max(0, copies.length - keepCopies));
      await Promise.all(old.map((file) => removeQuietly(path.join(folder, file))));
    } catch {
      // The write was done; an old copy that stays is cleaned by the next one.
    }
  }

  async function syncFolder(): Promise<void> {
    if (process.platform === 'win32') return;
    try {
      const handle = await fs.open(serverDir, 'r');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    } catch {
      // The rename is done: failing to sync the folder is not a reason to undo it.
    }
  }

  async function snapshot(name: ConfigFileName, reason: string): Promise<FileCopy> {
    writeGuard.assertWritable();
    return serial(async () => {
      const found = await readBytes(name).catch(() => null);
      if (!found)
        throw new AppError('INI_UNREADABLE', `The ${name} is not a file that can be read`);
      const copy = await writeCopy(name, found.bytes);
      await pruneCopies(name);
      logger.info({ file: name, reason, copyId: copy.copyId }, 'copy of a game file made');
      return copy;
    });
  }

  async function replaceConfigFile(
    name: ConfigFileName,
    change: { expectedSha256: string; text: string },
  ): Promise<FileCopy & { sha256: string }> {
    writeGuard.assertWritable();
    return serial(async () => {
      let current: Awaited<ReturnType<typeof readBytes>>;
      try {
        current = await readBytes(name);
      } catch {
        throw failed(name, 'the file could not be read');
      }
      // Missing is a change too: the file is never created from nothing.
      if (!current || sha256Of(current.bytes) !== change.expectedSha256) {
        throw new AppError('FILE_CHANGED', `The ${name} changed since it was read`);
      }

      const copy = await writeCopy(name, current.bytes);

      const target = pathOf(name);
      const temporary = path.join(
        serverDir,
        `.${fileNames[name]}${TEMPORARY_PREFIX}${randomBytes(6).toString('hex')}`,
      );
      try {
        const handle = await fs.open(temporary, 'wx', current.mode);
        try {
          await handle.writeFile(change.text, 'utf8');
          // The mode of the original, whatever the umask of the process is.
          await handle.chmod(current.mode);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await fs.rename(temporary, target);
      } catch {
        throw failed(name, 'the new content could not be put in place');
      } finally {
        // After a rename that worked there is nothing here to delete.
        await removeQuietly(temporary);
      }

      await syncFolder();
      await pruneCopies(name);
      return {
        copyId: copy.copyId,
        createdAt: copy.createdAt,
        sha256: sha256Of(Buffer.from(change.text, 'utf8')),
      };
    });
  }

  async function removeStaleTemporaries(): Promise<number> {
    try {
      const names = (await fs.readdir(serverDir)).filter((file) => file.includes(TEMPORARY_PREFIX));
      await Promise.all(names.map((file) => removeQuietly(path.join(serverDir, file))));
      if (names.length > 0)
        logger.warn({ count: names.length }, 'leftover temporary files removed');
      return names.length;
    } catch {
      return 0;
    }
  }

  return { readConfigFile, snapshot, replaceConfigFile, removeStaleTemporaries };
}
