import fs from 'node:fs/promises';
import path from 'node:path';
import { parseWorkshopRegistry, type InstalledVersions } from '../../core/workshop-registry';
import { type Logger } from '../../platform/logger';

// Project Zomboid on the Workshop of Steam.
export const WORKSHOP_APP_ID = 108600;
export const WORKSHOP_REGISTRY_FILE = `appworkshop_${WORKSHOP_APP_ID}.acf`;
// 4 KB for a dozen mods: a file this big is not the one of the SteamCMD.
export const MAX_WORKSHOP_REGISTRY_BYTES = 2 * 1024 * 1024;

// The date of the installed version of each mod, by Workshop ID. null when the file cannot be read
// now ("I do not know"); a mod with no entry is simply not in the map.
export interface InstalledVersionSource {
  read(): Promise<InstalledVersions | null>;
}

export const noInstalledVersions: InstalledVersionSource = { read: () => Promise.resolve(null) };

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

// Read only, from the folder of steamapps that is mounted read only: `<dir>/workshop/` holds the
// file. The SteamCMD writes it when the game starts, so it is read again every time, never kept.
// A file that is missing is normal (the game never started, or the sample mode) and is silent; one
// that cannot be read, is cut or is too big is a warning with no path and no content in it.
export function createInstalledVersionReader({
  dir,
  logger,
}: {
  dir: string;
  logger: Pick<Logger, 'warn'>;
}): InstalledVersionSource {
  const file = path.join(dir, 'workshop', WORKSHOP_REGISTRY_FILE);

  return {
    async read() {
      let text: string;
      try {
        const { size } = await fs.stat(file);
        if (size > MAX_WORKSHOP_REGISTRY_BYTES) {
          logger.warn({ size }, 'the Workshop registry is too big to be the one of the SteamCMD');
          return null;
        }
        text = await fs.readFile(file, 'utf8');
      } catch (error) {
        const code = errorCode(error);
        if (code !== 'ENOENT') logger.warn({ code }, 'could not read the Workshop registry');
        return null;
      }
      const versions = parseWorkshopRegistry(text);
      if (versions === null) logger.warn({}, 'the Workshop registry is not readable');
      return versions;
    },
  };
}
