import { describe, expect, it } from 'vitest';
import {
  WORLD_CATEGORY_IDS,
  WORLD_CATEGORY_INFO,
  WorldCategory,
  WorldGroup,
  WorldSetting,
  SettingValue,
} from './world';

const setting = {
  key: 'ZombieConfig.PopulationMultiplier',
  name: 'Multiplicador de população',
  kind: 'float',
  value: 0.65,
};

describe('WorldSetting', () => {
  it('takes the least an option has', () => {
    expect(WorldSetting.parse(setting)).toEqual(setting);
  });

  it('takes the raw value of each kind', () => {
    for (const [kind, value] of [
      ['enum', 4],
      ['bool', true],
      ['int', 20],
      ['float', 0.8],
      ['text', 'a;b'],
    ] as const) {
      expect(WorldSetting.safeParse({ ...setting, kind, value }).success).toBe(true);
    }
  });

  it('refuses a kind it does not know, such as locked: read-only is a property', () => {
    expect(WorldSetting.safeParse({ ...setting, kind: 'locked' }).success).toBe(false);
    const version = {
      key: 'VERSION',
      name: 'Versão do arquivo',
      kind: 'int',
      value: 6,
      readOnly: { reason: 'Escrita pelo jogo.' },
    };

    expect(WorldSetting.parse(version)).toEqual(version);
    expect(WorldSetting.safeParse({ ...version, readOnly: { reason: '' } }).success).toBe(false);
  });

  it('takes a list with the number and the label together', () => {
    const list = {
      ...setting,
      key: 'Zombies',
      kind: 'enum',
      value: 4,
      default: 4,
      choices: [
        { value: 1, label: 'Insano' },
        { value: 4, label: 'Normal' },
      ],
    };

    expect(WorldSetting.parse(list)).toEqual(list);
    expect(WorldSetting.safeParse({ ...list, choices: [] }).success).toBe(false);
    expect(WorldSetting.safeParse({ ...list, choices: [{ value: 1.5, label: 'x' }] }).success).toBe(
      false,
    );
  });

  it('describes the link between Zombies and the multiplier from both sides', () => {
    const drives = {
      ...setting,
      key: 'Zombies',
      kind: 'enum',
      value: 4,
      drives: { key: 'ZombieConfig.PopulationMultiplier', values: { '1': 2.5, '4': 0.65 } },
    };
    const drivenBy = {
      ...setting,
      drivenBy: { key: 'Zombies', name: 'População de zumbis', exceptValue: 4 },
    };

    expect(WorldSetting.parse(drives)).toEqual(drives);
    expect(WorldSetting.parse(drivenBy)).toEqual(drivenBy);
    expect(
      WorldSetting.safeParse({ ...drives, drives: { key: 'A', values: { '1': 'x' } } }).success,
    ).toBe(false);
  });

  it('carries who left a pending change and who changed it last', () => {
    const author = { kind: 'user', id: 2, name: 'Bia' };
    const full = {
      ...setting,
      undescribed: true,
      caution: true,
      pending: { changeId: 5, value: 1.2, author, createdAt: '2026-12-16T12:00:00.000Z' },
      lastChange: { author, at: '2026-12-15T12:00:00.000Z' },
    };

    expect(WorldSetting.parse(full)).toEqual(full);
    expect(WorldSetting.safeParse({ ...full, pending: { changeId: 5, value: 1 } }).success).toBe(
      false,
    );
  });

  it('refuses a key that is not a path of the file and a field that does not belong', () => {
    expect(WorldSetting.safeParse({ ...setting, key: 'A.B.C.D' }).success).toBe(false);
    expect(WorldSetting.safeParse({ ...setting, administrators: [] }).success).toBe(false);
  });
});

describe('SettingValue', () => {
  it('is a number, a boolean or a text', () => {
    for (const value of [1, 0.5, false, 'abc', '']) {
      expect(SettingValue.safeParse(value).success).toBe(true);
    }
    expect(SettingValue.safeParse(null).success).toBe(false);
    expect(SettingValue.safeParse([1]).success).toBe(false);
  });
});

describe('WorldGroup and WorldCategory', () => {
  it('has a group of a mod with the link and the note for a section that is missing', () => {
    const group = {
      name: 'Fast Reading',
      abbr: 'FR',
      workshopId: '1111111111',
      emptyNote: 'As opções aparecem depois que o servidor ligar uma vez com este mod.',
      settings: [],
    };

    expect(WorldGroup.parse(group)).toEqual(group);
    expect(WorldGroup.safeParse({ ...group, workshopId: 'abc' }).success).toBe(false);
  });

  it('has the 15 categories of the design, once each', () => {
    expect(WORLD_CATEGORY_IDS).toHaveLength(15);
    expect(new Set(WORLD_CATEGORY_IDS).size).toBe(15);
  });

  it('takes a category with its groups and refuses an id that is not one of the 15', () => {
    const category = {
      id: 'zombie-population',
      name: 'População de zumbis',
      count: 18,
      groups: [{ settings: [setting] }],
    };

    expect(WorldCategory.parse(category)).toEqual(category);
    expect(WorldCategory.safeParse({ ...category, id: 'other' }).success).toBe(false);
    expect(WorldCategory.safeParse({ ...category, count: -1 }).success).toBe(false);
  });
});

describe('WORLD_CATEGORY_INFO', () => {
  it('names the 15 categories in the order of the ids', () => {
    expect(WORLD_CATEGORY_INFO.map(({ id }) => id)).toEqual([...WORLD_CATEGORY_IDS]);
    expect(WORLD_CATEGORY_INFO.every(({ name }) => name.length > 0)).toBe(true);
  });
});
