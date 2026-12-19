import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WORKSHOP_FIXTURES } from '../../../test/workshop';
import { MAX_MOD_INFO_BYTES } from '../../modules/mods';
import { createWorkshopFiles } from './index';

const logger = { warn: vi.fn() };
const files = (dir = WORKSHOP_FIXTURES) => createWorkshopFiles({ dir, logger });

beforeEach(() => logger.warn.mockClear());

describe('readItem', () => {
  it('lists the folders of mods/ in order, each with the mod.info that applies', async () => {
    const item = await files().readItem('1000000001');

    expect(item?.mods.map((mod) => mod.folder)).toEqual([
      'ExampleVehicles',
      'ExampleVehiclesTrailers',
    ]);
    expect(item?.mods[0]?.modInfo).toContain('id=ExampleVehicles');
  });

  it('takes the highest version folder before the mod.info of the folder itself', async () => {
    const item = await files().readItem('1000000001');

    const trailers = item?.mods.find((mod) => mod.folder === 'ExampleVehiclesTrailers');
    expect(trailers?.modInfo).toContain('id=ExampleVehiclesTrailers');
  });

  it('falls back to common when nothing else has a mod.info', async () => {
    const item = await files().readItem('1000000010');

    expect(item?.mods[0]?.modInfo).toContain('id=OnlyCommon');
  });

  it('gathers the map folders of the mod and of its version folder', async () => {
    const item = await files().readItem('1000000003');

    expect(item?.mods[0]?.maps.sort()).toEqual(['example_map', 'example_town']);
  });

  it('gives no map for a mod without them', async () => {
    expect((await files().readItem('1000000002'))?.mods[0]?.maps).toEqual([]);
  });

  it('answers null for an item without a folder and for an id that is not digits', async () => {
    expect(await files().readItem('1000000099')).toBeNull();
    expect(await files().readItem('../1000000001')).toBeNull();
    expect(await files().readItem('')).toBeNull();
  });

  it('answers an item that has no mods/ yet with an empty list', async () => {
    expect(await files().readItem('1000000009')).toEqual({ mods: [] });
  });

  it('cuts a file over the limit one byte past it, so the reader refuses it', async () => {
    const item = await files().readItem('1000000008');

    expect(Buffer.byteLength(item?.mods[0]?.modInfo ?? '')).toBe(MAX_MOD_INFO_BYTES + 1);
  });
});

describe('with links', () => {
  let base: string;
  let outside: string;

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz-workshop-'));
    outside = await fs.mkdtemp(path.join(os.tmpdir(), 'dz-outside-'));
    await fs.cp(WORKSHOP_FIXTURES, base, { recursive: true });
    await fs.mkdir(path.join(outside, 'mods', 'Secret'), { recursive: true });
    await fs.writeFile(path.join(outside, 'mods', 'Secret', 'mod.info'), 'id=Secret\n');
  });
  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  });

  it('ignores an item folder that is a link to outside the Workshop folder', async () => {
    await fs.symlink(outside, path.join(base, '1000000050'), 'junction');

    expect(await files(base).readItem('1000000050')).toBeNull();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('ignores a mod folder that is a link to outside', async () => {
    await fs.symlink(
      path.join(outside, 'mods', 'Secret'),
      path.join(base, '1000000002', 'mods', 'Linked'),
      'junction',
    );

    const library = await files(base).readItem('1000000002');

    expect(library?.mods.map((mod) => mod.folder)).toEqual(['ExampleLib']);
  });

  // Windows only lets an administrator link a file; the folder links above cover it there.
  it('ignores a mod.info that is a link to outside', async ({ skip }) => {
    const file = path.join(base, '1000000007', 'mods', 'Renamed', 'mod.info');
    await fs.rm(file);
    try {
      await fs.symlink(path.join(outside, 'mods', 'Secret', 'mod.info'), file);
    } catch {
      skip();
    }

    expect((await files(base).readItem('1000000007'))?.mods[0]?.modInfo).toBeNull();
  });

  it('does not put the path in the warning', async () => {
    await fs.symlink(outside, path.join(base, '1000000050'), 'junction');

    await files(base).readItem('1000000050');

    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(outside);
  });
});
