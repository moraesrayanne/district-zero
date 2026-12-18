import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCapturedLogger } from '../../platform/logger/capture';
import {
  createInstalledVersionReader,
  MAX_WORKSHOP_REGISTRY_BYTES,
  noInstalledVersions,
  WORKSHOP_REGISTRY_FILE,
} from './workshop-registry';

const SAMPLE = fileURLToPath(
  new URL(`../../../test/fixtures/steamapps/workshop/${WORKSHOP_REGISTRY_FILE}`, import.meta.url),
);

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'dz-workshop-registry-'));
  mkdirSync(path.join(dir, 'workshop'));
  file = path.join(dir, 'workshop', WORKSHOP_REGISTRY_FILE);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function create() {
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  return { reader: createInstalledVersionReader({ dir, logger: captured.logger }), captured };
}

describe('createInstalledVersionReader', () => {
  it('reads the date of the installed version of the 3 mods of the sample, by Workshop ID', async () => {
    copyFileSync(SAMPLE, file);

    const versions = await create().reader.read();

    expect([...(versions?.keys() ?? [])]).toEqual(['1000000001', '1000000002', '1000000003']);
    expect(versions?.get('1000000002')?.toISOString()).toBe('2025-11-24T16:00:00.000Z');
  });

  it('answers null, with no warning, when the file is not there yet', async () => {
    const { reader, captured } = create();

    expect(await reader.read()).toBeNull();
    expect(captured.text()).toBe('');
  });

  it('answers null, with a warning that has no path in it, when the file cannot be read', async () => {
    mkdirSync(file);
    const { reader, captured } = create();

    expect(await reader.read()).toBeNull();
    expect(captured.text()).toContain('could not read the Workshop registry');
    expect(captured.text()).not.toContain(dir);
  });

  it('answers null for a file that is empty or cut, and reads the new one once it is whole', async () => {
    const { reader, captured } = create();
    writeFileSync(file, '');
    expect(await reader.read()).toBeNull();
    writeFileSync(file, '"AppWorkshop"\n{\n"WorkshopItemsInstalled"\n{\n"1000000001"\n{\n"timeupd');
    expect(await reader.read()).toBeNull();
    expect(captured.text()).toContain('is not readable');

    copyFileSync(SAMPLE, file);

    expect((await reader.read())?.size).toBe(3);
  });

  it('reads the file again every time, so the new date shows after the game starts', async () => {
    const { reader } = create();
    copyFileSync(SAMPLE, file);
    const before = (await reader.read())?.get('1000000002');

    writeFileSync(file, readFileSync(SAMPLE, 'utf8').replace('"1764000000"', '"1765000000"'));
    const after = (await reader.read())?.get('1000000002');

    expect(before?.toISOString()).toBe('2025-11-24T16:00:00.000Z');
    expect(after?.toISOString()).toBe('2025-12-06T05:46:40.000Z');
  });

  it('refuses a file too big to be the one of the SteamCMD', async () => {
    writeFileSync(file, 'x'.repeat(MAX_WORKSHOP_REGISTRY_BYTES + 1));
    const { reader, captured } = create();

    expect(await reader.read()).toBeNull();
    expect(captured.text()).toContain('too big');
  });

  it('only reads: the file is the same, byte for byte and date, after reading it', async () => {
    copyFileSync(SAMPLE, file);
    chmodSync(file, 0o444);
    const before = { bytes: readFileSync(file), mtime: statSync(file).mtimeMs };

    await create().reader.read();

    expect(readFileSync(file).equals(before.bytes)).toBe(true);
    expect(statSync(file).mtimeMs).toBe(before.mtime);
  });
});

describe('noInstalledVersions', () => {
  it('does not know', async () => {
    expect(await noInstalledVersions.read()).toBeNull();
  });
});
