import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { type Config } from '../config';

export const EXAMPLE_INI = 'district.ini';

export interface PrepareDevDataOptions {
  // The synthetic example (apps/api/test/fixtures/district.ini).
  exampleIni: string;
}

// Creates the folders the self-check looks at and, if it is not there yet, the example .ini.
// Never overwrites: a folder or a file that already exists is left exactly as it is.
export async function prepareDevData(
  config: Pick<Config, 'dirs' | 'serverName'>,
  { exampleIni }: PrepareDevDataOptions,
): Promise<{ createdIni: boolean }> {
  await Promise.all(
    Object.values(config.dirs).map((folder) => fs.mkdir(folder, { recursive: true })),
  );

  try {
    await fs.copyFile(
      exampleIni,
      path.join(config.dirs.server, `${config.serverName}.ini`),
      constants.COPYFILE_EXCL,
    );
    return { createdIni: true };
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return { createdIni: false };
    }
    throw error;
  }
}
