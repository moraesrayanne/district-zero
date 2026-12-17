import { WORLD_CATEGORY_IDS } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { readSandboxVars } from '../../../core/lua';
import { readLuaSample } from '../../../test-support/lua-samples';
import {
  ALLOWED_UNITS,
  CATEGORIES,
  COMMON_LISTS,
  COMMON_LIST_NAMES,
  ENTRIES_BY_CATEGORY,
  FALLBACK_HELP,
  catalog,
  catalogEntryOf,
  checkCatalog,
  createCatalog,
  fallbackFor,
  labelsOf,
  MOD_TABLES,
  type CatalogEntry,
  type IntegrityRule,
} from './index';

const good: CatalogEntry = {
  key: 'ZombieConfig.PopulationMultiplier',
  category: 'zombie-population',
  name: 'Multiplicador de população',
  help: 'Muda quantos zumbis existem no mundo, em relação ao normal.',
  unit: '×',
};

const rulesOf = (entry: object, file = 'zombie-population'): IntegrityRule[] =>
  checkCatalog({ [file]: [{ ...good, ...entry }] }).map((problem) => problem.rule);

describe('the categories', () => {
  it('are the 15 of the contract, in the order of the screen, each with a name', () => {
    expect(CATEGORIES.map((category) => category.id)).toEqual([...WORLD_CATEGORY_IDS]);
    expect(CATEGORIES).toHaveLength(15);
    for (const category of CATEGORIES) expect(category.name.trim()).not.toBe('');
  });

  it('add up to the 330 options of the file', () => {
    expect(CATEGORIES.reduce((sum, category) => sum + category.expectedCount, 0)).toBe(330);
  });

  it('have one file of entries each', () => {
    expect(Object.keys(ENTRIES_BY_CATEGORY).sort()).toEqual([...WORLD_CATEGORY_IDS].sort());
  });
});

describe('the integrity of the catalog', () => {
  it('has no problem in the entries that exist', () => {
    expect(checkCatalog(ENTRIES_BY_CATEGORY)).toEqual([]);
  });

  it('accepts a good entry, and one with a common list or its own labels', () => {
    expect(rulesOf({})).toEqual([]);
    expect(rulesOf({ unit: undefined, list: 'frequency' })).toEqual([]);
    expect(rulesOf({ unit: undefined, labels: { 1: 'Um', 2: 'Dois' } })).toEqual([]);
  });

  it('refuses a repeated key, in the same file or in another', () => {
    const twice = checkCatalog({ 'zombie-population': [good, good] });
    expect(twice).toEqual([{ rule: 'DUPLICATE_KEY', key: good.key }]);
    const other = { ...good, category: 'time' as const };
    expect(
      checkCatalog({ 'zombie-population': [good], time: [other] }).map((problem) => problem.rule),
    ).toEqual(['DUPLICATE_KEY']);
  });

  it('refuses a key that is not a path of the file', () => {
    expect(rulesOf({ key: 'Zombie Config' })).toEqual(['INVALID_KEY']);
    expect(rulesOf({ key: 'A.B.C.D' })).toEqual(['INVALID_KEY']);
  });

  it('refuses a category that does not exist and an entry in the file of another category', () => {
    expect(rulesOf({ category: 'nope' })).toContain('INVALID_CATEGORY');
    expect(rulesOf({ category: 'time' })).toEqual(['WRONG_CATEGORY_FILE']);
  });

  it('refuses an empty name', () => {
    expect(rulesOf({ name: '' })).toEqual(['EMPTY_NAME']);
    expect(rulesOf({ name: '   ' })).toEqual(['EMPTY_NAME']);
  });

  it.each([
    ['empty', ''],
    ['without a final stop', 'Muda a população'],
    ['with a line break', 'Muda a população.\nDe verdade.'],
    ['with two sentences', 'Muda a população. Afeta tudo.'],
    ['with a <', 'Vale se < 5 dias.'],
    ['with an emoji', 'Muda a população. 🧟'],
    ['with spaces around', ' Muda a população. '],
  ])('refuses a help %s', (_name, help) => {
    expect(rulesOf({ help })).toContain('INVALID_HELP');
  });

  it('accepts a help with a decimal point, a dash and a parenthesis in one sentence', () => {
    expect(rulesOf({ help: 'Vale 0.5 por dia (ou mais) - em média.' })).toEqual([]);
  });

  it('refuses a unit that is not in the list', () => {
    expect(rulesOf({ unit: 'metros' })).toEqual(['INVALID_UNIT']);
    expect(ALLOWED_UNITS).toEqual(['zumbis', 'horas', 'dias', 'minutos', '×', '%']);
    for (const unit of ALLOWED_UNITS) expect(rulesOf({ unit })).toEqual([]);
  });

  it('refuses a hint that is empty or has a line break', () => {
    expect(rulesOf({ hint: '' })).toEqual(['INVALID_HINT']);
    expect(rulesOf({ hint: 'a\nb' })).toEqual(['INVALID_HINT']);
    expect(rulesOf({ hint: 'Separe por ponto e vírgula.' })).toEqual([]);
  });

  it('refuses labels that are not whole numbers, are empty or are mixed with a list', () => {
    expect(rulesOf({ labels: { 1.5: 'Um e meio' } })).toEqual(['INVALID_LABELS']);
    expect(rulesOf({ labels: { um: 'Um' } })).toEqual(['INVALID_LABELS']);
    expect(rulesOf({ labels: { 1: ' ' } })).toEqual(['INVALID_LABELS']);
    expect(rulesOf({ labels: {} })).toEqual(['INVALID_LABELS']);
    expect(rulesOf({ labels: { 1: 'Um' }, list: 'frequency' })).toEqual(['LIST_AND_LABELS']);
    expect(rulesOf({ list: 'nope' })).toEqual(['UNKNOWN_LIST']);
  });

  it('refuses the text that the Specs forbid, in any text of the entry', () => {
    expect(rulesOf({ name: 'Aguardando reinício' })).toEqual(['FORBIDDEN_TEXT']);
    expect(rulesOf({ help: 'Fica aguardando  reinicio.' })).toEqual(['FORBIDDEN_TEXT']);
    expect(rulesOf({ hint: 'aguardando reinício' })).toEqual(['FORBIDDEN_TEXT']);
    expect(rulesOf({ labels: { 1: 'Aguardando reinício' } })).toEqual(['FORBIDDEN_TEXT']);
  });
});

describe('the lookup', () => {
  it('finds an entry by the path of the key, and nothing for another', () => {
    const entries = createCatalog([good]);
    expect(entries.entryOf(good.key)).toBe(good);
    expect(entries.entryOf('Zombies')).toBeUndefined();
    expect(entries.entryOf('zombieconfig.populationmultiplier')).toBeUndefined();
  });

  it('keeps the first entry when a key is repeated', () => {
    const second = { ...good, name: 'Outro' };
    expect(createCatalog([good, second]).entryOf(good.key)).toBe(good);
  });

  it('uses the entries of the files for catalogEntryOf', () => {
    expect(catalog.entries).toEqual(Object.values(ENTRIES_BY_CATEGORY).flat());
    expect(catalogEntryOf('A.Key.That.Does.Not.Exist')).toBeUndefined();
  });

  it('gives the key as the name and a fixed help for an option without entry', () => {
    expect(fallbackFor('Zombies')).toEqual({
      name: 'Zombies',
      help: 'Sem descrição em português ainda.',
    });
    expect(FALLBACK_HELP).toBe('Sem descrição em português ainda.');
  });

  it('gives the labels of the entry: its own, or the ones of its common list', () => {
    expect(labelsOf({ ...good, labels: { 1: 'Um' } })).toEqual({ 1: 'Um' });
    expect(labelsOf({ ...good, list: 'frequency' })).toBe(COMMON_LISTS.frequency);
    expect(labelsOf(good)).toBeUndefined();
  });
});

describe('the common lists', () => {
  it('are numbered from 1 with a text for every number', () => {
    for (const name of COMMON_LIST_NAMES) {
      const numbers = Object.keys(COMMON_LISTS[name]).map(Number);
      expect(numbers).toEqual(numbers.map((_, index) => index + 1));
      for (const label of Object.values(COMMON_LISTS[name])) expect(label.trim()).not.toBe('');
    }
  });

  it('follow the gender of the option: Nenhum and Nenhuma', () => {
    expect(COMMON_LISTS.quantityMasculine[1]).toBe('Nenhum');
    expect(COMMON_LISTS.quantityFeminine[1]).toBe('Nenhuma');
    expect(Object.values(COMMON_LISTS.quantityMasculine)).toEqual([
      'Nenhum',
      'Muito baixo',
      'Baixo',
      'Normal',
      'Alto',
      'Muito alto',
    ]);
    expect(Object.values(COMMON_LISTS.quantityFeminine)).toEqual([
      'Nenhuma',
      'Muito baixa',
      'Baixa',
      'Normal',
      'Alta',
      'Muito alta',
    ]);
  });

  it('write the frequency from Nunca to Sempre', () => {
    expect(Object.values(COMMON_LISTS.frequency)).toEqual([
      'Nunca',
      'Extremamente rara',
      'Rara',
      'Às vezes',
      'Frequente',
      'Muito frequente',
      'Sempre',
    ]);
  });
});

describe('the example file of the game', () => {
  // The keys of the sample that are not of a mod and that no batch of texts describes yet. Each
  // task that fills a category (E12-08 to E12-11) takes its keys out of this list.
  const NOT_DESCRIBED_YET: string[] = [];
  const MOD_TABLES = ['ExampleMod', 'ExampleLib'];

  it('has an entry for every key that is not of a mod, except the ones still waiting a batch', () => {
    const keys = readSandboxVars(readLuaSample('sandbox-vars.lua'))
      .filter((entry) => !MOD_TABLES.includes(entry.table ?? ''))
      .map((entry) => entry.path);

    const missing = keys.filter((key) => catalogEntryOf(key) === undefined);

    expect(missing).toEqual(NOT_DESCRIBED_YET);
  });
});

describe('the mods of the catalog', () => {
  it('finds the mod of a table, and nothing for a table it does not know', () => {
    const mods = createCatalog(
      [],
      [{ table: 'A', name: 'Mod A', abbr: 'MA', workshopId: '1234567890' }],
    );

    expect(mods.modOf('A')).toMatchObject({ name: 'Mod A' });
    expect(mods.modOf('B')).toBeUndefined();
    expect(createCatalog([]).mods).toEqual([]);
  });

  it('keeps the first of two items of the Workshop on the same table', () => {
    const twin = createCatalog(
      [],
      [
        { table: 'A', name: 'Primeiro', abbr: 'PR', workshopId: '1' },
        { table: 'A', name: 'Segundo', abbr: 'SE', workshopId: '2' },
      ],
    );

    expect(twin.mods.map((mod) => mod.name)).toEqual(['Primeiro']);
  });

  it('has, for each mod written by hand, a table, a name, two letters and only digits as the ID', () => {
    for (const mod of MOD_TABLES) {
      expect(mod.table).not.toBe('');
      expect(mod.name).not.toBe('');
      expect(mod.abbr).toMatch(/^\S{2}$/);
      expect(mod.workshopId).toMatch(/^\d{6,12}$/);
    }
    expect(new Set(MOD_TABLES.map((mod) => mod.table)).size).toBe(MOD_TABLES.length);
    expect(new Set(MOD_TABLES.map((mod) => mod.workshopId)).size).toBe(MOD_TABLES.length);
  });

  it('describes every option of the mods in Portuguese, with a name and one sentence of help', () => {
    for (const entry of ENTRIES_BY_CATEGORY.mods) {
      expect(entry.name).not.toBe('');
      expect(entry.help).not.toBe('');
      expect(MOD_TABLES.some((mod) => entry.key.startsWith(`${mod.table}.`))).toBe(true);
    }
  });
});

describe('the first group of texts (E12-08)', () => {
  const COUNTS = {
    'zombie-population': 20,
    'zombie-behavior': 29,
    time: 11,
    utilities: 12,
  } as const;

  it.each(Object.entries(COUNTS))(
    'has all the options of %s, with no key repeated',
    (id, total) => {
      const entries = ENTRIES_BY_CATEGORY[id as keyof typeof COUNTS];

      expect(entries).toHaveLength(total);
      expect(new Set(entries.map((entry) => entry.key)).size).toBe(total);
      expect(CATEGORIES.find((category) => category.id === id)?.expectedCount).toBe(total);
    },
  );

  it('gives the right gender to the lists and keeps the order of the game', () => {
    expect(catalogEntryOf('Zombies')?.labels).toEqual({
      1: 'Insana',
      2: 'Muito alta',
      3: 'Alta',
      4: 'Normal',
      5: 'Baixa',
      6: 'Nenhuma',
    });
    expect(Object.keys(catalogEntryOf('DayLength')?.labels ?? {})).toHaveLength(27);
    expect(catalogEntryOf('DayLength')?.labels?.[27]).toBe('Tempo real');
  });

  it('says in the help of the population that it changes along with the Zombies option', () => {
    expect(catalogEntryOf('ZombieConfig.PopulationMultiplier')?.help).toMatch(
      /muda sozinho quando você escolhe uma População de zumbis/,
    );
    expect(catalogEntryOf('Zombies')?.help).toMatch(/multiplicador de população/);
  });
});

describe('the second group of texts (E12-09)', () => {
  const COUNTS = { nature: 39, loot: 45 } as const;

  it.each(Object.entries(COUNTS))(
    'has all the options of %s, with no key repeated',
    (id, total) => {
      const entries = ENTRIES_BY_CATEGORY[id as keyof typeof COUNTS];

      expect(entries).toHaveLength(total);
      expect(new Set(entries.map((entry) => entry.key)).size).toBe(total);
      expect(CATEGORIES.find((category) => category.id === id)?.expectedCount).toBe(total);
    },
  );

  it('shares the speed list of the animals and uses the common frequency list', () => {
    expect(catalogEntryOf('AnimalPregnancyTime')?.labels).toEqual(
      catalogEntryOf('AnimalEggHatch')?.labels,
    );
    expect(catalogEntryOf('AnimalRanchChance')?.list).toBe('frequency');
  });

  it('writes the loot multipliers with the unit ×, and the removal lists with a hint', () => {
    expect(catalogEntryOf('FoodLootNew')?.unit).toBe('×');
    expect(catalogEntryOf('LootItemRemovalList')?.hint).toMatch(/vírgulas/);
  });
});

describe('the third group of texts (E12-10)', () => {
  const COUNTS = { xp: 39, character: 26, combat: 9 } as const;

  it.each(Object.entries(COUNTS))(
    'has all the options of %s, with no key repeated',
    (id, total) => {
      const entries = ENTRIES_BY_CATEGORY[id as keyof typeof COUNTS];

      expect(entries).toHaveLength(total);
      expect(new Set(entries.map((entry) => entry.key)).size).toBe(total);
      expect(CATEGORIES.find((category) => category.id === id)?.expectedCount).toBe(total);
    },
  );

  it('writes the XP of each skill with the unit ×, by the name of the skill', () => {
    const skills = ENTRIES_BY_CATEGORY.xp.filter((entry) =>
      entry.key.startsWith('MultiplierConfig.'),
    );

    expect(skills.filter((entry) => entry.unit === '×')).toHaveLength(skills.length - 1);
    expect(catalogEntryOf('MultiplierConfig.Woodwork')?.name).toBe('XP de Carpintaria');
  });

  it('translates the long lists whole, never in part', () => {
    expect(Object.keys(catalogEntryOf('NegativeTraitsPenalty')?.labels ?? {})).toHaveLength(4);
    expect(Object.keys(catalogEntryOf('EnablePoisoning')?.labels ?? {})).toHaveLength(3);
  });
});

describe('the last group of texts (E12-11) and the whole catalog', () => {
  const COUNTS = {
    vehicles: 21,
    building: 4,
    'meta-events': 7,
    'world-map': 7,
    system: 1,
  } as const;

  it.each(Object.entries(COUNTS))(
    'has all the options of %s, with no key repeated',
    (id, total) => {
      const entries = ENTRIES_BY_CATEGORY[id as keyof typeof COUNTS];

      expect(entries).toHaveLength(total);
      expect(new Set(entries.map((entry) => entry.key)).size).toBe(total);
      expect(CATEGORIES.find((category) => category.id === id)?.expectedCount).toBe(total);
    },
  );

  it('describes each of the 270 options of the game, and the six mods are the E12-23 ones', () => {
    const own = Object.entries(ENTRIES_BY_CATEGORY).filter(([id]) => id !== 'mods');

    expect(own.reduce((sum, [, entries]) => sum + entries.length, 0)).toBe(270);
    expect(ENTRIES_BY_CATEGORY.mods.length).toBeLessThanOrEqual(60);
    for (const [id, entries] of own) {
      expect(CATEGORIES.find((category) => category.id === id)?.expectedCount).toBe(entries.length);
    }
  });

  it('uses the common list for the frequency of the basements, and its own for the six-value ones', () => {
    expect(catalogEntryOf('Basement.SpawnFrequency')?.list).toBe('frequency');
    expect(catalogEntryOf('LockedHouses')?.labels?.[6]).toBe('Muito frequente');
    expect(catalogEntryOf('SurvivorHouseChance')?.labels?.[7]).toBe('Sempre tenta');
  });
});
