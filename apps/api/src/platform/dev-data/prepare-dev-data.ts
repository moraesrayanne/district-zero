import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { type Config } from '../config';

export const EXAMPLE_INI = 'district.ini';

export const EXAMPLE_MANIFEST = 'steamapps/appmanifest_380870.acf';

export const EXAMPLE_WORKSHOP_REGISTRY = 'steamapps/workshop/appworkshop_108600.acf';

export interface PrepareDevDataOptions {
  // The synthetic example (apps/api/test/fixtures/district.ini).
  exampleIni: string;
  // The synthetic appmanifest of the game (apps/api/test/fixtures/steamapps), so the dashboard
  // has a version to show.
  exampleManifest?: string;
  // The synthetic registry of the Workshop of the SteamCMD (apps/api/test/fixtures/steamapps/workshop),
  // so the update notice of the mods has a date to compare.
  exampleWorkshopRegistry?: string;
  // The reduced example of the SandboxVars.lua (apps/api/test/fixtures/lua/sandbox-vars.lua), so the
  // Mundo screen has options to show.
  exampleSandboxVars?: string;
  // A synthetic backup result (apps/api/test/fixtures/backup/success.json), for run/.
  exampleBackupResult?: string;
}

// true when it made the copy, false when the destination was already there.
async function copyIfMissing(source: string, destination: string): Promise<boolean> {
  try {
    await fs.copyFile(source, destination, constants.COPYFILE_EXCL);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return false;
    throw error;
  }
}

// Creates the folders the self-check looks at and, if they are not there yet, the example .ini,
// the example SandboxVars.lua and the example appmanifest. Never overwrites: a folder or a file that already exists is left
// exactly as it is.
export async function prepareDevData(
  config: Pick<Config, 'dirs' | 'serverName'>,
  {
    exampleIni,
    exampleManifest,
    exampleWorkshopRegistry,
    exampleSandboxVars,
    exampleBackupResult,
  }: PrepareDevDataOptions,
): Promise<{ createdIni: boolean; createdManifest: boolean; createdSandboxVars: boolean }> {
  await Promise.all(
    Object.values(config.dirs).map((folder) => fs.mkdir(folder, { recursive: true })),
  );

  const createdIni = await copyIfMissing(
    exampleIni,
    path.join(config.dirs.server, `${config.serverName}.ini`),
  );
  const createdSandboxVars =
    exampleSandboxVars !== undefined &&
    (await copyIfMissing(
      exampleSandboxVars,
      path.join(config.dirs.server, `${config.serverName}_SandboxVars.lua`),
    ));
  const createdManifest =
    exampleManifest !== undefined &&
    (await copyIfMissing(
      exampleManifest,
      path.join(config.dirs.steamapps, path.basename(exampleManifest)),
    ));
  if (exampleWorkshopRegistry !== undefined) {
    const folder = path.join(config.dirs.steamapps, 'workshop');
    await fs.mkdir(folder, { recursive: true });
    await copyIfMissing(
      exampleWorkshopRegistry,
      path.join(folder, path.basename(exampleWorkshopRegistry)),
    );
  }
  // Without it the backup status would be "unknown" all the time in development.
  if (exampleBackupResult !== undefined) {
    await copyIfMissing(exampleBackupResult, path.join(config.dirs.run, 'backup-result.json'));
  }
  return { createdIni, createdManifest, createdSandboxVars };
}
