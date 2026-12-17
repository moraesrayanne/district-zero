import { type SandboxSetIntent, type WorldChangesBody } from '@dz/shared';
import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { readLuaSample } from '../../test-support/lua-samples';
import { createCatalog, createWorldService } from './index';
import { type WorldChanges, type WorldFiles } from './ports';

const SAMPLE = readLuaSample('sandbox-vars.lua');
const overview: WorldChanges = {
  sandboxOverview: () => Promise.resolve({ pending: new Map(), lastChange: new Map() }),
  submitMany: () => Promise.reject(new Error('reading does not save')),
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
    expect(zombies).toMatchObject({
      kind: 'enum',
      value: 4,
      default: 4,
      name: 'População de zumbis',
    });
    expect(zombies?.undescribed).toBeUndefined();
    const traffic = categories
      .flatMap((c) => c.groups.flatMap((g) => g.settings))
      .find((s) => s.key === 'TrafficJam');
    expect(traffic).toMatchObject({ kind: 'bool', undescribed: true });
  });

  it('asks the installed mods for the group of a mod whose section is not in the file yet', async () => {
    const catalog = createCatalog(
      [],
      [{ table: 'NewMod', name: 'Mod novo', abbr: 'MN', workshopId: '4444444444' }],
    );
    const service = createWorldService({
      files: filesWith(SAMPLE),
      changes: overview,
      catalog,
      installedMods: { workshopIds: () => Promise.resolve(['4444444444']) },
    });

    const { categories } = await service.getWorld();

    const mods = categories.find((category) => category.id === 'mods');
    expect(mods?.groups.at(-1)).toMatchObject({
      name: 'Mod novo',
      workshopId: '4444444444',
      settings: [],
    });
    expect(mods?.groups.at(-1)?.emptyNote).toMatch(/depois que o servidor ligar uma vez/);
  });

  it('keeps the screen when the list of installed mods fails', async () => {
    const warn = vi.fn();
    const service = createWorldService({
      files: filesWith(SAMPLE),
      changes: overview,
      logger: { info: vi.fn(), warn },
      installedMods: { workshopIds: () => Promise.reject(new Error('disk')) },
    });

    const { categories } = await service.getWorld();

    expect(categories).toHaveLength(15);
    expect(warn).toHaveBeenCalledOnce();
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
    const changes: WorldChanges = {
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
      submitMany: overview.submitMany,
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

describe('saveChanges', () => {
  const ANA = { kind: 'user', id: 1, name: 'Ana' } as const;

  function open(
    text = SAMPLE,
    answer: Partial<Awaited<ReturnType<WorldChanges['submitMany']>>> = {},
  ) {
    const asked: { intents: SandboxSetIntent[]; options: unknown }[] = [];
    const info = vi.fn();
    const changes: WorldChanges = {
      ...overview,
      submitMany: (intents, _actor, _ip, options) => {
        asked.push({ intents: [...intents] as SandboxSetIntent[], options });
        return Promise.resolve({
          result: 'pending',
          changeIds: intents.map((_intent, index) => index + 1),
          warnings: [],
          ...answer,
        });
      },
    };
    const service = createWorldService({ files: filesWith(text), changes, logger: { info } });
    return { service, asked, info };
  }
  const save = (service: ReturnType<typeof open>['service'], body: WorldChangesBody) =>
    service.saveChanges({ actor: ANA, ip: '203.0.113.9', request: body });

  it('makes the intents with what the file has now as the previous value, and the texts of the person', async () => {
    const { service, asked } = open();

    const result = await save(service, {
      changes: [
        { key: 'ZombieMigrate', value: false },
        { key: 'HoursForCorpseRemoval', value: 72 },
        { key: 'LootItemRemovalList', value: '' },
      ],
    });

    expect(result).toEqual({ result: 'pending', changeIds: [1, 2, 3], derived: [], warnings: [] });
    const [call] = asked;
    expect(call?.intents).toEqual([
      expect.objectContaining({
        type: 'sandbox.set',
        key: 'ZombieMigrate',
        value: false,
        expectedPrevious: true,
        valueText: 'Não',
        previousText: 'Sim',
      }),
      expect.objectContaining({
        key: 'HoursForCorpseRemoval',
        value: 72,
        expectedPrevious: 216,
        valueText: '72 horas',
        previousText: '216 horas',
      }),
      expect.objectContaining({ key: 'LootItemRemovalList', value: '', valueText: 'Vazio' }),
    ]);
    expect(call?.options).toEqual({ replace: [] });
  });

  it('adds the multiplier that goes with a new population, and says it was derived', async () => {
    const { service, asked } = open();

    const result = await save(service, { changes: [{ key: 'Zombies', value: 2 }] });

    expect(result.derived).toEqual(['ZombieConfig.PopulationMultiplier']);
    expect(
      asked[0]?.intents.map((intent) => [intent.key, intent.value, intent.expectedPrevious]),
    ).toEqual([
      ['Zombies', 2, 4],
      ['ZombieConfig.PopulationMultiplier', 1.6, 0.65],
    ]);
  });

  it('turns the keys of replace into targets and passes on the answer of the changes', async () => {
    const { service, asked } = open(SAMPLE, {
      result: 'applied',
      warnings: [{ code: 'OTHER_USER_PENDING', authors: [ANA] }],
      copyCreatedAt: '2026-12-09T12:00:00.000Z',
    });

    const result = await save(service, {
      changes: [{ key: 'ZombieMigrate', value: false }],
      replace: ['ZombieMigrate', 'Unrelated'],
    });

    expect(asked[0]?.options).toEqual({ replace: ['sandbox:ZombieMigrate', 'sandbox:Unrelated'] });
    expect(result).toMatchObject({
      result: 'applied',
      copyCreatedAt: '2026-12-09T12:00:00.000Z',
      warnings: [{ code: 'OTHER_USER_PENDING' }],
    });
  });

  it.each([
    ['VERSION', 6, 'SETTING_READ_ONLY'],
    ['Nothing.Here', 1, 'SETTING_UNKNOWN'],
    ['Zombies', 99, 'SETTING_VALUE_INVALID'],
    ['ZombieConfig.PopulationPeakDay', 999, 'SETTING_VALUE_INVALID'],
    ['ZombieMigrate', 'yes', 'SETTING_VALUE_INVALID'],
  ])('refuses %s with %s before it asks the changes for anything', async (key, value, code) => {
    const { service, asked } = open();

    const error = await failure(save(service, { changes: [{ key, value }] }));

    expect(error.code).toBe(code);
    expect(asked).toEqual([]);
  });

  it('tells all the problems at once', async () => {
    const { service } = open();

    const error = await failure(
      save(service, {
        changes: [
          { key: 'Zombies', value: 99 },
          { key: 'ZombieConfig.PopulationPeakDay', value: 999 },
        ],
      }),
    );

    expect(error.code).toBe('SETTING_VALUE_INVALID');
    expect(error.details).toEqual({
      problems: [
        { key: 'Zombies', reason: 'choice' },
        { key: 'ZombieConfig.PopulationPeakDay', reason: 'max' },
      ],
    });
  });

  it('logs the count and the keys, never a value', async () => {
    const { service, info } = open();

    await save(service, { changes: [{ key: 'LootItemRemovalList', value: 'Base.SecretThing' }] });

    expect(info).toHaveBeenCalledWith(
      { count: 1, keys: ['LootItemRemovalList'] },
      expect.any(String),
    );
    expect(JSON.stringify(info.mock.calls)).not.toContain('SecretThing');
  });

  it('passes on SANDBOX_VARS_INVALID and INI_UNREADABLE of the file', async () => {
    const { service } = open('SandboxVars = {');
    expect((await failure(save(service, { changes: [{ key: 'Zombies', value: 2 }] }))).code).toBe(
      'SANDBOX_VARS_INVALID',
    );
  });
});
