import fs from 'node:fs/promises';
import { MAX_MOD_INFO_BYTES, type WorkshopFiles, type WorkshopModFolder } from '../../modules/mods';
import { FileAccessError } from '../files/errors';
import { resolveReadPath } from '../files/resolve-read-path';
import { type Logger } from '../logger';

// B42 keeps the files of each version of the game in a folder named after it (`42`, `42.13`).
const VERSION_FOLDER = /^\d+(?:\.\d+)*$/;

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

// Only reads. Every path goes through resolveReadPath, so a link that leads out of the folder of
// the Workshop is as if it was not there.
export function createWorkshopFiles({
  dir,
  logger,
}: {
  dir: string;
  logger: Pick<Logger, 'warn'>;
}): WorkshopFiles {
  // The real path of `relative` when it is inside the folder and exists; null otherwise.
  async function locate(relative: string): Promise<string | null> {
    try {
      return await resolveReadPath(dir, relative);
    } catch (error) {
      if (error instanceof FileAccessError) {
        logger.warn({}, 'a path of the Workshop folder leads out of it and was ignored');
        return null;
      }
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return null;
      throw error;
    }
  }

  // The names of the folders inside `relative` (links to folders count, if they stay inside).
  async function folders(relative: string): Promise<string[]> {
    const real = await locate(relative);
    if (real === null) return [];
    let names: string[];
    try {
      names = (await fs.readdir(real)).sort();
    } catch (error) {
      if (errorCode(error) === 'ENOTDIR') return [];
      throw error;
    }
    const found: string[] = [];
    for (const name of names) {
      const entry = await locate(`${relative}/${name}`);
      if (entry === null) continue;
      if ((await fs.stat(entry)).isDirectory()) found.push(name);
    }
    return found;
  }

  async function readModInfo(relative: string): Promise<string | null> {
    const file = await locate(relative);
    if (file === null) return null;
    let handle: fs.FileHandle;
    try {
      handle = await fs.open(file, 'r');
    } catch (error) {
      if (errorCode(error) === 'EISDIR') return null;
      throw error;
    }
    try {
      if (!(await handle.stat()).isFile()) return null;
      // One byte past the limit is enough for the reader to refuse it.
      const buffer = Buffer.alloc(MAX_MOD_INFO_BYTES + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return buffer.subarray(0, bytesRead).toString('utf8');
    } finally {
      await handle.close();
    }
  }

  // Where a mod keeps its files: the version folders, newest first, then the folder itself, then
  // `common`. The rule is the same for the mod.info and for the maps.
  async function readFolder(base: string, folder: string): Promise<WorkshopModFolder> {
    const root = `${base}/${folder}`;
    const children = await folders(root);
    const versions = children.filter((name) => VERSION_FOLDER.test(name)).sort(compareVersions);
    const layers = [
      ...versions.reverse().map((name) => `${root}/${name}`),
      root,
      ...(children.includes('common') ? [`${root}/common`] : []),
    ];

    let modInfo: string | null = null;
    for (const layer of layers) {
      modInfo = await readModInfo(`${layer}/mod.info`);
      if (modInfo !== null) break;
    }

    const maps = new Set<string>();
    for (const layer of layers) {
      for (const map of await folders(`${layer}/media/maps`)) maps.add(map);
    }
    return { folder, modInfo, maps: [...maps] };
  }

  return {
    async readItem(workshopId) {
      if (!/^\d{1,20}$/.test(workshopId)) return null;
      if ((await locate(workshopId)) === null) return null;
      const base = `${workshopId}/mods`;
      const result: WorkshopModFolder[] = [];
      for (const folder of await folders(base)) result.push(await readFolder(base, folder));
      return { mods: result };
    },
  };
}
