import { WorldCategory, type SettingChoice, type WorldSetting } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { readSandboxVars } from '../../core/lua';
import { readLuaSample } from '../../test-support/lua-samples';
import { type SandboxOverview } from '../changes';
import { buildWorld, GAME_TABLES, MOD_SECTION_MISSING, NEW_OPTIONS_GROUP } from './build';
import { createCatalog, type CatalogEntry } from './catalog';
import { NO_RULES, type WorldRules } from './ports';

const SAMPLE = readLuaSample('sandbox-vars.lua');
const ANA = { kind: 'user', id: 1, name: 'Ana' } as const;
const EMPTY: SandboxOverview = { pending: new Map(), lastChange: new Map() };

const entry = (
  key: string,
  category: CatalogEntry['category'],
  extra: Partial<CatalogEntry> = {},
): CatalogEntry => ({
  key,
  category,
  name: `Nome de ${key}`,
  help: `Ajuda de ${key}.`,
  ...extra,
});

const CATALOG = createCatalog([
  entry('Zombies', 'zombie-population', { list: 'quantityFeminine' }),
  entry('ZombieMigrate', 'zombie-behavior'),
  entry('StartYear', 'time'),
  entry('FoodLootNew', 'loot', { unit: '×' }),
  entry('HoursForCorpseRemoval', 'nature', { unit: 'horas' }),
  entry('LootItemRemovalList', 'loot', { hint: 'Separe por ponto e vírgula.' }),
  entry('PlaceDirtAboveground', 'world-map', { caution: true }),
  entry('GeneratorSpawning', 'utilities', {
    labels: { 1: 'Nenhum', 2: 'Raríssimo', 3: 'Muito raro', 4: 'Raro', 5: 'Normal' },
  }),
  entry('VERSION', 'system'),
  entry('ZombieConfig.PopulationMultiplier', 'zombie-population'),
  entry('Removed.Option', 'time'),
]);

const world = (
  text = SAMPLE,
  overview: SandboxOverview = EMPTY,
  rules: WorldRules = NO_RULES,
  catalog = CATALOG,
  installed: ReadonlySet<string> = new Set(),
) => buildWorld(readSandboxVars(text), catalog, overview, rules, installed);

const settings = (categories: ReturnType<typeof world>) =>
  new Map(
    categories.flatMap((category) =>
      category.groups.flatMap((group) => group.settings).map((setting) => [setting.key, setting]),
    ),
  );

const settingOf = (key: string, ...args: Parameters<typeof world>): WorldSetting => {
  const found = settings(world(...args)).get(key);
  if (!found) throw new Error(`No setting ${key}`);
  return found;
};

describe('buildWorld: the shape', () => {
  it('gives the 15 categories in order, and every option of the file exactly once', () => {
    const categories = world();

    expect(categories).toHaveLength(15);
    expect(categories.map((category) => category.id)).toEqual([
      'zombie-population',
      'zombie-behavior',
      'time',
      'nature',
      'utilities',
      'loot',
      'xp',
      'character',
      'combat',
      'vehicles',
      'building',
      'meta-events',
      'world-map',
      'mods',
      'system',
    ]);
    const all = categories.flatMap((c) => c.groups.flatMap((g) => g.settings.map((s) => s.key)));
    expect(all.sort()).toEqual(
      readSandboxVars(SAMPLE)
        .map((item) => item.path)
        .sort(),
    );
    expect(categories.reduce((sum, category) => sum + category.count, 0)).toBe(all.length);
  });

  it('is valid for the contract of the API', () => {
    for (const category of world()) expect(() => WorldCategory.parse(category)).not.toThrow();
  });

  it('counts the options that this file has in each category', () => {
    const byId = new Map(world().map((category) => [category.id, category.count]));
    expect(byId.get('zombie-population')).toBe(2);
    expect(byId.get('loot')).toBe(2);
    expect(byId.get('time')).toBe(1);
    expect(byId.get('mods')).toBe(9);
    expect(byId.get('combat')).toBe(0);
  });

  it('keeps the order of the file inside a category, and a group for each mod', () => {
    const categories = world();
    const population = categories.find((category) => category.id === 'zombie-population');
    expect(population?.groups).toHaveLength(1);
    expect(population?.groups[0]?.settings.map((s) => s.key)).toEqual([
      'Zombies',
      'ZombieConfig.PopulationMultiplier',
    ]);
    const mods = categories.find((category) => category.id === 'mods');
    expect(mods?.groups.map((group) => group.name)).toEqual(['ExampleMod', 'ExampleLib']);
    expect(mods?.groups.map((group) => group.settings.length)).toEqual([5, 4]);
  });

  it('gives the empty unnamed group to a category that has nothing, and none to Mods without mods', () => {
    const none = world(`SandboxVars = {\n    Zombies = 4,\n}\n`);
    expect(none.find((category) => category.id === 'combat')?.groups).toEqual([{ settings: [] }]);
    expect(none.find((category) => category.id === 'mods')?.groups).toEqual([]);
    expect(none.find((category) => category.id === 'mods')?.count).toBe(0);
  });

  it('puts the notes of the categories that have one', () => {
    const categories = world();
    expect(categories.find((category) => category.id === 'mods')?.note).toBe(
      'Um grupo por mod instalado',
    );
    expect(categories.find((category) => category.id === 'loot')?.note).toBeUndefined();
  });
});

describe('buildWorld: the kind and the fields of each type', () => {
  it('writes a list as enum, with the labels of the catalog, the default and no limits', () => {
    const zombies = settingOf('Zombies');
    expect(zombies).toMatchObject({
      kind: 'enum',
      name: 'Nome de Zombies',
      help: 'Ajuda de Zombies.',
      value: 4,
      default: 4,
    });
    expect(zombies.choices).toEqual([
      { value: 1, label: 'Nenhuma' },
      { value: 2, label: 'Muito baixa' },
      { value: 3, label: 'Baixa' },
      { value: 4, label: 'Normal' },
      { value: 5, label: 'Alta' },
      { value: 6, label: 'Muito alta' },
    ]);
    expect(zombies.min).toBeUndefined();
    expect(zombies.undescribed).toBeUndefined();
  });

  it('uses the own labels of an entry, and the english of the file where it has none', () => {
    const generator = settingOf('GeneratorSpawning');
    expect(generator.choices?.map((choice) => choice.label)).toEqual([
      'Nenhum',
      'Raríssimo',
      'Muito raro',
      'Raro',
      'Normal',
      'Common',
      'Abundant',
    ]);
  });

  it('writes a whole number with its limits and a decimal as float with a unit', () => {
    expect(settingOf('ZombieConfig.PopulationPeakDay')).toMatchObject({
      kind: 'int',
      value: 28,
      default: 28,
      min: 1,
      max: 365,
    });
    expect(settingOf('FoodLootNew')).toMatchObject({
      kind: 'float',
      value: 0.8,
      default: 0.8,
      min: 0,
      max: 4,
      unit: '×',
    });
    expect(settingOf('HoursForCorpseRemoval')).toMatchObject({
      kind: 'float',
      value: 216,
      unit: 'horas',
    });
  });

  it('writes a yes-or-no as bool and a text as text with the hint, without default', () => {
    const migrate = settingOf('ZombieMigrate');
    expect(migrate).toMatchObject({ kind: 'bool', value: true });
    expect(migrate.default).toBeUndefined();
    expect(migrate.choices).toBeUndefined();
    expect(settingOf('LootItemRemovalList')).toMatchObject({
      kind: 'text',
      value: '',
      hint: 'Separe por ponto e vírgula.',
    });
  });

  it('marks as cautious what the game warns about and what the catalog marks', () => {
    // RollsMultiplier has the [!] warning in the file and no catalog entry.
    expect(settingOf('RollsMultiplier').caution).toBe(true);
    expect(settingOf('PlaceDirtAboveground').caution).toBe(true);
    expect(settingOf('FoodLootNew').caution).toBeUndefined();
    // A choice "not recommended" is not a warning about the whole option.
    expect(settingOf('GeneratorSpawning').caution).toBeUndefined();
  });

  it('keeps a value that the list does not have, with a label that says so', () => {
    const text = SAMPLE.replace('Zombies = 4,', 'Zombies = 9,');
    const zombies = settingOf('Zombies', text);
    expect(zombies.value).toBe(9);
    expect(zombies.kind).toBe('enum');
    const last = zombies.choices?.at(-1) as SettingChoice;
    expect(last).toEqual({ value: 9, label: 'Valor fora da lista (9)' });
    expect(zombies.choices).toHaveLength(7);
  });

  it('applies the rules: read only, drives and drivenBy', () => {
    const rules: WorldRules = {
      readOnlyOf: (key) => (key === 'VERSION' ? { reason: 'Controlado pelo jogo.' } : undefined),
      drivesOf: (key) =>
        key === 'Zombies'
          ? { key: 'ZombieConfig.PopulationMultiplier', values: { '4': 0.65 } }
          : undefined,
      drivenByOf: (key) =>
        key === 'ZombieConfig.PopulationMultiplier'
          ? { key: 'Zombies', exceptValue: 7 }
          : undefined,
    };
    expect(settingOf('VERSION', SAMPLE, EMPTY, rules)).toMatchObject({
      kind: 'int',
      readOnly: { reason: 'Controlado pelo jogo.' },
    });
    expect(settingOf('Zombies', SAMPLE, EMPTY, rules).drives).toEqual({
      key: 'ZombieConfig.PopulationMultiplier',
      values: { '4': 0.65 },
    });
    expect(settingOf('ZombieConfig.PopulationMultiplier', SAMPLE, EMPTY, rules).drivenBy).toEqual({
      key: 'Zombies',
      name: 'Nome de Zombies',
      exceptValue: 7,
    });
    expect(settingOf('Zombies').drives).toBeUndefined();
    expect(settingOf('VERSION').readOnly).toBeUndefined();
  });
});

describe('buildWorld: an option that the catalog does not know', () => {
  it('shows it with the key as the name, the fallback help and undescribed, editable by its type', () => {
    const text = SAMPLE.replace('Zombies = 4,', 'Zombies = 4,\n    BrandNewOption = 5,');
    const created = settingOf('BrandNewOption', text);
    expect(created).toMatchObject({
      key: 'BrandNewOption',
      name: 'BrandNewOption',
      help: 'Sem descrição em português ainda.',
      kind: 'int',
      value: 5,
      undescribed: true,
    });
    expect(created.readOnly).toBeUndefined();
  });

  it('puts a game option without entry in the group "Opções novas do jogo" of Mundo e mapa', () => {
    const categories = world();
    const map = categories.find((category) => category.id === 'world-map');
    const fresh = map?.groups.find((group) => group.name === NEW_OPTIONS_GROUP);
    expect(fresh?.settings.map((s) => s.key)).toContain('WaterShutModifier');
    expect(fresh?.settings.every((s) => s.undescribed)).toBe(true);
    // PlaceDirtAboveground has an entry in this category: it is in the unnamed group.
    expect(map?.groups[0]?.settings.map((s) => s.key)).toEqual(['PlaceDirtAboveground']);
    expect(map?.count).toBe(map?.groups.reduce((sum, group) => sum + group.settings.length, 0));
  });

  it('does not create the group when every game option is described', () => {
    const text = 'SandboxVars = {\n    Zombies = 4,\n}\n';
    const map = world(text).find((category) => category.id === 'world-map');
    expect(map?.groups.map((group) => group.name)).toEqual([undefined]);
  });

  it('turns a table that is not of the game into a group of Mods, described or not', () => {
    expect(GAME_TABLES).not.toContain('ExampleMod');
    const categories = world();
    const mods = categories.find((category) => category.id === 'mods');
    const first = mods?.groups[0]?.settings[0];
    expect(first).toMatchObject({ key: 'ExampleMod.TankCost', undescribed: true });

    const described = createCatalog([
      entry('ExampleMod.TankCost', 'mods', { name: 'Custo do tanque' }),
    ]);
    const again = world(SAMPLE, EMPTY, NO_RULES, described);
    const tank = again.find((c) => c.id === 'mods')?.groups[0]?.settings[0];
    expect(tank).toMatchObject({ name: 'Custo do tanque' });
    expect(tank?.undescribed).toBeUndefined();
  });

  it('ignores the entry of the catalog whose option the file does not have', () => {
    expect(settings(world()).has('Removed.Option')).toBe(false);
  });
});

describe('buildWorld: the changes', () => {
  it('shows the pending change of another person and the last change on the right option', () => {
    const overview: SandboxOverview = {
      pending: new Map([
        ['Zombies', { changeId: 7, value: 2, author: ANA, createdAt: '2026-12-09T12:00:00.000Z' }],
      ]),
      lastChange: new Map([['FoodLootNew', { author: ANA, at: '2026-12-08T10:00:00.000Z' }]]),
    };

    const zombies = settingOf('Zombies', SAMPLE, overview);
    // The value is the one of the file, not the pending one.
    expect(zombies.value).toBe(4);
    expect(zombies.pending).toEqual({
      changeId: 7,
      value: 2,
      author: ANA,
      createdAt: '2026-12-09T12:00:00.000Z',
    });
    expect(zombies.lastChange).toBeUndefined();
    expect(settingOf('FoodLootNew', SAMPLE, overview).lastChange).toEqual({
      author: ANA,
      at: '2026-12-08T10:00:00.000Z',
    });
    expect(settingOf('ZombieMigrate', SAMPLE, overview).pending).toBeUndefined();
  });
});

describe('buildWorld: speed', () => {
  it('builds the sample enlarged to 400 options in less than 100 ms', () => {
    const lines = Array.from(
      { length: 400 },
      (_, index) => `    -- Min: 0 Max: 100 Default: 10\n    Extra${index} = ${index % 100},`,
    );
    const text = `SandboxVars = {\n${lines.join('\n')}\n}\n`;
    const started = performance.now();

    const categories = buildWorld(readSandboxVars(text), CATALOG, EMPTY, NO_RULES);

    expect(performance.now() - started).toBeLessThan(100);
    expect(categories.reduce((sum, category) => sum + category.count, 0)).toBe(400);
  });
});

describe('buildWorld: the groups of the mods', () => {
  const EXAMPLE_MOD = {
    table: 'ExampleMod',
    name: 'Mod de exemplo',
    abbr: 'ME',
    workshopId: '1111111111',
  };
  const OTHER_MOD = { table: 'Other', name: 'Outro mod', abbr: 'OM', workshopId: '2222222222' };
  const withMods = createCatalog([], [EXAMPLE_MOD, OTHER_MOD]);
  const modsOf = (categories: ReturnType<typeof world>) =>
    categories.find((category) => category.id === 'mods');

  it('gives a mod of the catalog its name, tile and page in the Workshop', () => {
    const groups = modsOf(world(SAMPLE, EMPTY, NO_RULES, withMods))?.groups;

    expect(groups?.[0]).toMatchObject({
      name: 'Mod de exemplo',
      abbr: 'ME',
      workshopId: '1111111111',
    });
    expect(groups?.[0]?.settings).toHaveLength(5);
  });

  it('shows a table the catalog does not know by its name, with no link', () => {
    const groups = modsOf(world())?.groups;

    expect(groups?.map((group) => group.name)).toEqual(['ExampleMod', 'ExampleLib']);
    expect(groups?.[0]?.abbr).toBeUndefined();
    expect(groups?.[0]?.workshopId).toBeUndefined();
  });

  it('adds an empty group, with the note, for an installed mod whose section is not in the file', () => {
    const groups = modsOf(
      world(SAMPLE, EMPTY, NO_RULES, withMods, new Set(['2222222222'])),
    )?.groups;

    expect(groups?.map((group) => group.name)).toEqual([
      'Mod de exemplo',
      'ExampleLib',
      'Outro mod',
    ]);
    expect(groups?.[2]).toEqual({
      name: 'Outro mod',
      abbr: 'OM',
      workshopId: '2222222222',
      emptyNote: MOD_SECTION_MISSING,
      settings: [],
    });
  });

  it('adds no note for an installed mod that already has its section', () => {
    const groups = modsOf(
      world(SAMPLE, EMPTY, NO_RULES, withMods, new Set(['1111111111'])),
    )?.groups;

    expect(groups?.some((group) => group.emptyNote !== undefined)).toBe(false);
  });

  it('keeps the group of a mod that is not installed any more while the file has its section', () => {
    const groups = modsOf(world(SAMPLE, EMPTY, NO_RULES, withMods, new Set()))?.groups;

    expect(groups?.[0]?.name).toBe('Mod de exemplo');
    expect(groups?.[0]?.settings.length).toBeGreaterThan(0);
  });

  it('makes one group for two items of the Workshop on the same table, the first one winning', () => {
    const twin = createCatalog([], [EXAMPLE_MOD, { ...EXAMPLE_MOD, workshopId: '3333333333' }]);
    const groups = modsOf(world(SAMPLE, EMPTY, NO_RULES, twin, new Set(['3333333333'])))?.groups;

    expect(groups?.filter((group) => group.name === 'Mod de exemplo')).toHaveLength(1);
    expect(groups?.[0]?.workshopId).toBe('1111111111');
  });

  it('counts only the options of the file, so an empty group adds none', () => {
    const categories = world(SAMPLE, EMPTY, NO_RULES, withMods, new Set(['2222222222']));

    expect(modsOf(categories)?.count).toBe(9);
  });

  it('is accepted by the contract of the API', () => {
    const categories = world(SAMPLE, EMPTY, NO_RULES, withMods, new Set(['2222222222']));

    for (const category of categories) expect(() => WorldCategory.parse(category)).not.toThrow();
  });
});
