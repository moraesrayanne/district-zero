import { randomBytes } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SELF_CHECK_DIRS,
  type SelfCheckDir,
  type SelfCheckFailure,
  type SelfCheckReason,
  type SelfCheckResult,
} from '@dz/shared';
import { type Config } from '../platform/config';
import { type Logger } from '../platform/logger';

export const SELF_CHECK_TIMEOUT_MS = 5000;
// Never the name of a game file; a leftover from an interrupted run is deleted by the next one.
export const PROBE_PREFIX = '.dz-selfcheck-';

type Reasons = SelfCheckReason[];

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

async function folderProblem(folder: string): Promise<SelfCheckReason | null> {
  try {
    const info = await fs.stat(folder);
    return info.isDirectory() ? null : 'MISSING_DIR';
  } catch (error) {
    return errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR'
      ? 'MISSING_DIR'
      : 'NOT_READABLE';
  }
}

async function removeIfPresent(file: string): Promise<void> {
  try {
    await fs.rm(file, { force: true });
  } catch {
    // Best effort: if the folder is the problem, the checks report it.
  }
}

async function removeStaleProbes(folder: string): Promise<void> {
  try {
    const names = await fs.readdir(folder);
    const stale = names.filter((name) => name.startsWith(PROBE_PREFIX));
    await Promise.all(stale.map((name) => removeIfPresent(path.join(folder, name))));
  } catch {
    // Same as above.
  }
}

function probeFile(folder: string): string {
  return path.join(folder, `${PROBE_PREFIX}${randomBytes(6).toString('hex')}`);
}

async function writeProbe(file: string): Promise<void> {
  const handle = await fs.open(file, 'wx');
  try {
    await handle.write('dz-selfcheck\n');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function checkReadable(folder: string): Promise<Reasons> {
  const problem = await folderProblem(folder);
  if (problem) return [problem];
  try {
    await fs.access(folder, constants.R_OK);
    await fs.readdir(folder);
    return [];
  } catch {
    return ['NOT_READABLE'];
  }
}

async function checkRun(folder: string): Promise<Reasons> {
  const problem = await folderProblem(folder);
  if (problem) return [problem];
  await removeStaleProbes(folder);

  const file = probeFile(folder);
  try {
    await writeProbe(file);
    return [];
  } catch {
    return ['NOT_WRITABLE'];
  } finally {
    await removeIfPresent(file);
  }
}

interface IniLookup {
  info: Stats | null;
  problem: SelfCheckReason | null;
}

async function lookUpIni(folder: string, iniName: string): Promise<IniLookup> {
  try {
    const info = await fs.stat(path.join(folder, iniName));
    return info.isFile() ? { info, problem: null } : { info: null, problem: 'INI_NOT_FOUND' };
  } catch (error) {
    return {
      info: null,
      problem: errorCode(error) === 'ENOENT' ? 'INI_NOT_FOUND' : 'NOT_READABLE',
    };
  }
}

// The same sequence the file writer will use (write, fsync, rename in the same folder), on a file
// of its own: no game file is read, changed or renamed. The .ini only has its owner looked at.
async function checkServer(folder: string, iniName: string): Promise<Reasons> {
  const problem = await folderProblem(folder);
  if (problem) return [problem];
  await removeStaleProbes(folder);

  const ini = await lookUpIni(folder, iniName);
  const reasons: Reasons = ini.problem ? [ini.problem] : [];

  const written = probeFile(folder);
  const renamed = `${written}.renamed`;
  try {
    try {
      await writeProbe(written);
    } catch {
      return [...reasons, 'NOT_WRITABLE'];
    }
    try {
      await fs.rename(written, renamed);
      const owner = (await fs.stat(renamed)).uid;
      if (ini.info && owner !== ini.info.uid) reasons.push('OWNER_MISMATCH');
    } catch {
      reasons.push('RENAME_FAILED');
    }
    return reasons;
  } finally {
    await Promise.all([removeIfPresent(written), removeIfPresent(renamed)]);
  }
}

function checkFor(
  dir: SelfCheckDir,
  config: Pick<Config, 'dirs' | 'serverName'>,
): Promise<Reasons> {
  if (dir === 'server') return checkServer(config.dirs.server, `${config.serverName}.ini`);
  if (dir === 'run') return checkRun(config.dirs.run);
  return checkReadable(config.dirs[dir]);
}

// Never rejects: a check that hangs on a stuck mount is abandoned and counts as a failure.
async function withDeadline(work: Promise<Reasons>, timeoutMs: number): Promise<Reasons> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<Reasons>((resolve) => {
    timer = setTimeout(() => resolve(['TIMEOUT']), timeoutMs);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

export interface SelfCheckOptions {
  logger: Pick<Logger, 'info' | 'error'>;
  timeoutMs?: number;
}

// Runs once at startup (ADR-0010). Only the logical folder names and the reasons leave this
// function: full paths from the host go neither to the log nor to the result.
export async function runSelfCheck(
  config: Pick<Config, 'dirs' | 'serverName'>,
  { logger, timeoutMs = SELF_CHECK_TIMEOUT_MS }: SelfCheckOptions,
): Promise<SelfCheckResult> {
  const outcomes = await Promise.all(
    SELF_CHECK_DIRS.map((dir) => withDeadline(checkFor(dir, config), timeoutMs)),
  );

  const failures: SelfCheckFailure[] = SELF_CHECK_DIRS.flatMap((dir, index) =>
    (outcomes[index] ?? []).map((reason) => ({ dir, reason })),
  );

  if (failures.length === 0) {
    logger.info({ dirs: SELF_CHECK_DIRS }, 'self-check passed');
    return { ok: true };
  }

  for (const failure of failures) logger.error(failure, 'self-check failed');
  logger.error('writes are blocked until the API restarts with the problems fixed');
  return { ok: false, failures };
}
