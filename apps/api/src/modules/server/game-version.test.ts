import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCapturedLogger } from '../../platform/logger/capture';
import { createGameVersionReader, MANIFEST_FILE } from './game-version';

const SAMPLE = fileURLToPath(
  new URL('../../../test/fixtures/steamapps/appmanifest_380870.acf', import.meta.url),
);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'dz-game-version-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function create() {
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  return { reader: createGameVersionReader({ dir, logger: captured.logger }), captured };
}

describe('createGameVersionReader', () => {
  it('reads the version from the folder of the game', async () => {
    copyFileSync(SAMPLE, path.join(dir, MANIFEST_FILE));

    expect(await create().reader.read()).toEqual({
      buildId: '1000001',
      branch: 'example-branch',
      updatedAt: '2026-12-05T20:00:00.000Z',
    });
  });

  it('answers null, with a warning that has no path in it, when the file is not there', async () => {
    const { reader, captured } = create();

    expect(await reader.read()).toBeNull();
    expect(captured.text()).toContain('could not read the appmanifest');
    expect(captured.text()).not.toContain(dir);
  });

  it('answers null when the file is cut, and reads the new one once it is whole', async () => {
    const { reader, captured } = create();
    writeFileSync(path.join(dir, MANIFEST_FILE), '"AppState"\n{\n"buildid" "1');
    expect(await reader.read()).toBeNull();
    expect(captured.text()).toContain('not readable');

    copyFileSync(SAMPLE, path.join(dir, MANIFEST_FILE));

    expect(await reader.read()).toMatchObject({ buildId: '1000001' });
  });
});
