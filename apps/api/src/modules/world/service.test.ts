import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { readLuaSample } from '../../test-support/lua-samples';
import { createWorldService } from './index';
import { type ChangesOverview, type WorldFiles } from './ports';

const SAMPLE = readLuaSample('sandbox-vars.lua');
const overview: ChangesOverview = {
  sandboxOverview: () => Promise.resolve({ pending: new Map(), lastChange: new Map() }),
};

const filesWith = (text: string): WorldFiles => ({
  readConfigFile: () => Promise.resolve({ text, sha256: 'x' }),
});

async function failure(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('Expected an AppError');
}

describe('getWorld', () => {
  it('gives the categories of the sample, with the value of the file of each option', async () => {
    const service = createWorldService({ files: filesWith(SAMPLE), changes: overview });

    const { categories } = await service.getWorld();

    expect(categories).toHaveLength(15);
    const keys = categories.flatMap((c) => c.groups.flatMap((g) => g.settings.map((s) => s.key)));
    expect(keys).toHaveLength(29);
    const zombies = categories
      .flatMap((c) => c.groups.flatMap((g) => g.settings))
      .find((s) => s.key === 'Zombies');
    expect(zombies).toMatchObject({ kind: 'enum', value: 4, default: 4, undescribed: true });
  });

  it('reads the file on every call and keeps nothing', async () => {
    const read = vi.fn((name: 'sandboxVars') => {
      void name;
      return Promise.resolve({ text: SAMPLE, sha256: 'x' });
    });
    const service = createWorldService({ files: { readConfigFile: read }, changes: overview });

    await service.getWorld();
    await service.getWorld();

    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledWith('sandboxVars');
  });

  it('passes on INI_UNREADABLE when the file cannot be read', async () => {
    const files: WorldFiles = {
      readConfigFile: () =>
        Promise.reject(new AppError('INI_UNREADABLE', 'The sandboxVars could not be read')),
    };
    const service = createWorldService({ files, changes: overview });

    expect((await failure(service.getWorld())).code).toBe('INI_UNREADABLE');
  });

  it('says SANDBOX_VARS_INVALID with the reason and the line, and never a value', async () => {
    const text = 'SandboxVars = {\n    Password = "senha-senha-senha" .. "x",\n}\n';
    const service = createWorldService({ files: filesWith(text), changes: overview });

    const error = await failure(service.getWorld());

    expect(error.code).toBe('SANDBOX_VARS_INVALID');
    expect(error.details).toEqual({ reason: 'LUA_UNSUPPORTED', line: 2, key: 'Password' });
    expect(JSON.stringify({ message: error.message, details: error.details })).not.toContain(
      'senha-senha-senha',
    );
  });

  it('also refuses a file that was cut in the middle of a write', async () => {
    const service = createWorldService({
      files: filesWith(SAMPLE.slice(0, SAMPLE.length - 40)),
      changes: overview,
    });

    const error = await failure(service.getWorld());

    expect(error.code).toBe('SANDBOX_VARS_INVALID');
    expect(error.details).toMatchObject({ reason: 'LUA_UNEXPECTED_END' });
  });

  it('puts the pending changes of the overview on the options', async () => {
    const changes: ChangesOverview = {
      sandboxOverview: () =>
        Promise.resolve({
          pending: new Map([
            [
              'Zombies',
              {
                changeId: 3,
                value: 2,
                author: { kind: 'user' as const, id: 1, name: 'Ana' },
                createdAt: '2026-12-09T12:00:00.000Z',
              },
            ],
          ]),
          lastChange: new Map(),
        }),
    };
    const service = createWorldService({ files: filesWith(SAMPLE), changes });

    const { categories } = await service.getWorld();

    const zombies = categories
      .flatMap((category) => category.groups.flatMap((group) => group.settings))
      .find((setting) => setting.key === 'Zombies');
    expect(zombies?.pending?.changeId).toBe(3);
    expect(zombies?.value).toBe(4);
  });
});
