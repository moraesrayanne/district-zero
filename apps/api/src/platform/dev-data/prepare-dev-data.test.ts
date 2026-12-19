import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { prepareDevData } from './prepare-dev-data';

let root: string;
let exampleIni: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dz-dev-data-'));
  exampleIni = path.join(root, 'example.ini');
  writeFileSync(exampleIni, 'Mods=\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function configIn(base: string) {
  const result = loadConfig({
    NODE_ENV: 'development',
    DZ_DATA_DIR: path.join(base, 'data'),
    DZ_SERVER_DIR: path.join(base, 'Server'),
    DZ_LOGS_DIR: path.join(base, 'Logs'),
    DZ_WORKSHOP_DIR: path.join(base, 'workshop'),
    DZ_STEAMAPPS_DIR: path.join(base, 'steamapps'),
    DZ_RUN_DIR: path.join(base, 'run'),
  });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.config;
}

describe('prepareDevData', () => {
  it('creates the folders and the example .ini in an empty folder', async () => {
    const base = path.join(root, 'dev');
    const config = configIn(base);

    const result = await prepareDevData(config, { exampleIni });

    expect(result).toMatchObject({ createdIni: true });
    expect(readFileSync(path.join(base, 'Server', 'district.ini'), 'utf8')).toBe('Mods=\n');
    expect(statSync(path.join(base, 'run')).isDirectory()).toBe(true);
  });

  it('copies the example backup result to run/ once, and leaves one that is there', async () => {
    const base = path.join(root, 'dev');
    const exampleBackupResult = path.join(root, 'success.json');
    writeFileSync(exampleBackupResult, '{"example":1}');

    await prepareDevData(configIn(base), { exampleIni, exampleBackupResult });
    expect(readFileSync(path.join(base, 'run', 'backup-result.json'), 'utf8')).toBe(
      '{"example":1}',
    );

    writeFileSync(path.join(base, 'run', 'backup-result.json'), 'mine');
    await prepareDevData(configIn(base), { exampleIni, exampleBackupResult });
    expect(readFileSync(path.join(base, 'run', 'backup-result.json'), 'utf8')).toBe('mine');
  });

  it('does not overwrite an .ini that already exists', async () => {
    const base = path.join(root, 'dev');
    mkdirSync(path.join(base, 'Server'), { recursive: true });
    writeFileSync(path.join(base, 'Server', 'district.ini'), 'Mods=mine\n');

    const result = await prepareDevData(configIn(base), { exampleIni });

    expect(result).toMatchObject({ createdIni: false });
    expect(readFileSync(path.join(base, 'Server', 'district.ini'), 'utf8')).toBe('Mods=mine\n');
  });

  it('copies the example appmanifest once and leaves an existing one alone', async () => {
    const base = path.join(root, 'dev');
    const exampleManifest = path.join(root, 'appmanifest_380870.acf');
    writeFileSync(exampleManifest, 'example');

    const first = await prepareDevData(configIn(base), { exampleIni, exampleManifest });
    writeFileSync(path.join(base, 'steamapps', 'appmanifest_380870.acf'), 'mine');
    const second = await prepareDevData(configIn(base), { exampleIni, exampleManifest });

    expect(first.createdManifest).toBe(true);
    expect(second.createdManifest).toBe(false);
    expect(readFileSync(path.join(base, 'steamapps', 'appmanifest_380870.acf'), 'utf8')).toBe(
      'mine',
    );
  });

  it('copies the example Workshop registry once and leaves an existing one alone', async () => {
    const base = path.join(root, 'dev');
    const exampleWorkshopRegistry = path.join(root, 'appworkshop_108600.acf');
    writeFileSync(exampleWorkshopRegistry, 'example');
    const target = path.join(base, 'steamapps', 'workshop', 'appworkshop_108600.acf');

    await prepareDevData(configIn(base), { exampleIni, exampleWorkshopRegistry });
    expect(readFileSync(target, 'utf8')).toBe('example');

    writeFileSync(target, 'mine');
    await prepareDevData(configIn(base), { exampleIni, exampleWorkshopRegistry });
    expect(readFileSync(target, 'utf8')).toBe('mine');
  });

  it('copies the example SandboxVars.lua once and leaves an existing one alone', async () => {
    const base = path.join(root, 'dev');
    const exampleSandboxVars = path.join(root, 'sandbox-vars.lua');
    writeFileSync(exampleSandboxVars, 'SandboxVars = {}\n');
    const target = path.join(base, 'Server', 'district_SandboxVars.lua');

    const first = await prepareDevData(configIn(base), { exampleIni, exampleSandboxVars });
    expect(first.createdSandboxVars).toBe(true);
    expect(readFileSync(target, 'utf8')).toBe('SandboxVars = {}\n');

    writeFileSync(target, 'mine');
    const second = await prepareDevData(configIn(base), { exampleIni, exampleSandboxVars });
    expect(second.createdSandboxVars).toBe(false);
    expect(readFileSync(target, 'utf8')).toBe('mine');
  });

  it('does not create a SandboxVars.lua when no example is given', async () => {
    const base = path.join(root, 'dev');
    const result = await prepareDevData(configIn(base), { exampleIni });
    expect(result.createdSandboxVars).toBe(false);
  });
});
