import fs from 'node:fs/promises';
import path from 'node:path';
import { type ServerGame } from '@dz/shared';
import { parseAppManifest } from '../../core/app-manifest';
import { type Logger } from '../../platform/logger';

// Project Zomboid Dedicated Server on Steam.
export const GAME_APP_ID = 380870;
export const MANIFEST_FILE = `appmanifest_${GAME_APP_ID}.acf`;

// The version of the game installed on the disk. null when it cannot be read now: the caller
// keeps the last one it knew.
export interface GameVersionSource {
  read(): Promise<ServerGame | null>;
}

export const noGameVersion: GameVersionSource = { read: () => Promise.resolve(null) };

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

// Read only, from the folder that is mounted read only. A file that is missing, cut (SteamCMD is
// writing it) or without the keys is a warning and a `null`, never an error that stops anyone.
export function createGameVersionReader({
  dir,
  logger,
}: {
  dir: string;
  logger: Pick<Logger, 'warn'>;
}): GameVersionSource {
  return {
    async read() {
      let text: string;
      try {
        text = await fs.readFile(path.join(dir, MANIFEST_FILE), 'utf8');
      } catch (error) {
        logger.warn({ code: errorCode(error) }, 'could not read the appmanifest of the game');
        return null;
      }
      const manifest = parseAppManifest(text);
      if (manifest === null) {
        logger.warn({}, 'the appmanifest of the game is not readable');
        return null;
      }
      return {
        buildId: manifest.buildId,
        branch: manifest.branch,
        updatedAt: manifest.lastUpdated.toISOString(),
      };
    },
  };
}
