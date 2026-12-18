import { fileURLToPath } from 'node:url';
import { loadConfigOrExit } from '../config';
import {
  EXAMPLE_INI,
  EXAMPLE_MANIFEST,
  EXAMPLE_WORKSHOP_REGISTRY,
  prepareDevData,
} from './prepare-dev-data';

// Run by `yarn dev` before the API starts (the dev:prepare script).
const { config } = loadConfigOrExit();

if (config.env === 'production' || config.controller.mode !== 'simulated') {
  console.log('dev:prepare: nada a fazer fora do modo simulado de desenvolvimento.');
  process.exit(0);
}

const exampleIni = fileURLToPath(new URL(`../../../test/fixtures/${EXAMPLE_INI}`, import.meta.url));
const exampleManifest = fileURLToPath(
  new URL(`../../../test/fixtures/${EXAMPLE_MANIFEST}`, import.meta.url),
);
const exampleWorkshopRegistry = fileURLToPath(
  new URL(`../../../test/fixtures/${EXAMPLE_WORKSHOP_REGISTRY}`, import.meta.url),
);
const exampleSandboxVars = fileURLToPath(
  new URL('../../../test/fixtures/lua/sandbox-vars.lua', import.meta.url),
);
const exampleBackupResult = fileURLToPath(
  new URL('../../../test/fixtures/backup/success.json', import.meta.url),
);
const { createdIni } = await prepareDevData(config, {
  exampleIni,
  exampleManifest,
  exampleWorkshopRegistry,
  exampleSandboxVars,
  exampleBackupResult,
});
console.log(
  createdIni
    ? 'dev:prepare: pastas de exemplo prontas em apps/api/.dev-data (district.ini criado).'
    : 'dev:prepare: pastas de exemplo já existem; nada foi alterado.',
);
