import { describe, expect, it } from 'vitest';
import {
  AppliedKey,
  ChangeIntent,
  ChangeWarning,
  AppliedKeyRef,
  CHANGE_INTENT_TYPES,
  CHANGE_SET_STATUSES,
  ModChangeIntent,
  SandboxKey,
  SandboxSetIntent,
  SandboxValue,
  targetOf,
  titleOf,
  WorkshopId,
} from './changes';

const install = {
  type: 'mod.install',
  workshopId: '1111111111',
  title: 'Example mod',
  modIds: ['exampleModA', 'exampleModB'],
  maps: ['example_map'],
  requires: ['baseMod'],
};

const remove = {
  type: 'mod.remove',
  workshopId: '1111111111',
  title: 'Example mod',
  modIds: ['exampleModA'],
  maps: [],
};

const sandboxSet = {
  type: 'sandbox.set',
  key: 'ZombieConfig.PopulationMultiplier',
  value: 1.2,
  expectedPrevious: 0.65,
  name: 'Multiplicador de população',
  valueText: '1,20',
  previousText: '0,65',
};

describe('ChangeIntent', () => {
  it('accepts the three formats', () => {
    expect(ChangeIntent.parse(install)).toEqual(install);
    expect(ChangeIntent.parse(remove)).toEqual(remove);
    expect(ChangeIntent.parse(sandboxSet)).toEqual(sandboxSet);
  });

  it('lists the three types, for the column of the table', () => {
    expect(CHANGE_INTENT_TYPES).toEqual(['mod.install', 'mod.remove', 'sandbox.set']);
  });

  it('refuses a type it does not know', () => {
    expect(ChangeIntent.safeParse({ ...install, type: 'sandbox.reset' }).success).toBe(false);
  });

  it('keeps sandbox.set out of what the mods accept', () => {
    expect(ModChangeIntent.safeParse(install).success).toBe(true);
    expect(ModChangeIntent.safeParse(sandboxSet).success).toBe(false);
  });

  it('refuses a field that does not belong', () => {
    expect(ChangeIntent.safeParse({ ...install, extra: 1 }).success).toBe(false);
    expect(ChangeIntent.safeParse({ ...remove, requires: [] }).success).toBe(false);
  });

  it.each(['12a', 'abc', '', ' 1', '-1', '123456789012345678901'])(
    'refuses the Workshop ID %j',
    (workshopId) => {
      expect(ChangeIntent.safeParse({ ...install, workshopId }).success).toBe(false);
      expect(WorkshopId.safeParse(workshopId).success).toBe(false);
    },
  );

  it.each([
    ['a `;`', 'a;b'],
    ['an `=`', 'a=b'],
    ['a line break', 'a\nb'],
    ['a carriage return', 'a\rb'],
    ['a tab', 'a\tb'],
    ['a null character', 'a\u0000b'],
    ['a Unicode line separator', 'a\u2028b'],
    ['spaces at the ends', ' a '],
    ['the prefix of the file', '\\a'],
    ['nothing', ''],
  ])('refuses a Mod ID, a map and a dependency with %s', (_name, item) => {
    expect(ChangeIntent.safeParse({ ...install, modIds: ['ok', item] }).success).toBe(false);
    expect(ChangeIntent.safeParse({ ...install, maps: [item] }).success).toBe(false);
    expect(ChangeIntent.safeParse({ ...install, requires: [item] }).success).toBe(false);
    expect(ChangeIntent.safeParse({ ...remove, modIds: [item] }).success).toBe(false);
  });

  it('takes a map name with a space and a comma, as Map= allows', () => {
    // `Map=` keeps Muldraugh, KY: a folder with a comma is valid for the game.
    expect(ChangeIntent.safeParse({ ...install, maps: ['Muldraugh, KY'] }).success).toBe(true);
  });

  it('wants at least one Mod ID, and a title', () => {
    expect(ChangeIntent.safeParse({ ...install, modIds: [] }).success).toBe(false);
    // A removal may have no Mod ID of its own (all shared with another item).
    expect(ChangeIntent.safeParse({ ...remove, modIds: [] }).success).toBe(true);
    expect(ChangeIntent.safeParse({ ...install, title: '   ' }).success).toBe(false);
    expect(ChangeIntent.safeParse({ ...install, title: 'x'.repeat(201) }).success).toBe(false);
  });

  it('limits the number of items', () => {
    const many = Array.from({ length: 101 }, (_, index) => `mod${index}`);

    expect(ChangeIntent.safeParse({ ...install, modIds: many }).success).toBe(false);
    expect(ChangeIntent.safeParse({ ...install, requires: many }).success).toBe(false);
  });
});

describe('SandboxSetIntent', () => {
  it.each([
    ['a number', 4, 5],
    ['a decimal', 0.8, 1],
    ['a yes-or-no', true, false],
    ['a text', 'a;b', ''],
  ])('takes %s as the value', (_name, value, expectedPrevious) => {
    const parsed = SandboxSetIntent.safeParse({ ...sandboxSet, value, expectedPrevious });

    expect(parsed.success).toBe(true);
  });

  it.each(['A.B.C.D', '1Zombies', 'A..B', 'A.', '.A', 'A B', 'A-B', '', 'Zombies;'])(
    'refuses the key %j',
    (key) => {
      expect(SandboxSetIntent.safeParse({ ...sandboxSet, key }).success).toBe(false);
      expect(SandboxKey.safeParse(key).success).toBe(false);
    },
  );

  it.each(['Zombies', 'ZombieConfig.PopulationMultiplier', 'A.B.C', '_x1'])(
    'takes the key %j',
    (key) => {
      expect(SandboxKey.safeParse(key).success).toBe(true);
    },
  );

  it.each([
    ['a double quote', 'a"b'],
    ['a backslash', 'a\\b'],
    ['a line break', 'a\nb'],
    ['a tab', 'a\tb'],
    ['a Unicode line separator', 'a\u2028b'],
    ['a comment', 'a--b'],
    ['a long bracket', 'a]]b'],
    ['more than 200 characters', 'x'.repeat(201)],
  ])('refuses a text with %s', (_name, text) => {
    expect(SandboxValue.safeParse(text).success).toBe(false);
    expect(SandboxSetIntent.safeParse({ ...sandboxSet, value: text }).success).toBe(false);
    expect(SandboxSetIntent.safeParse({ ...sandboxSet, expectedPrevious: text }).success).toBe(
      false,
    );
  });

  it('takes the separators of a list and 200 characters', () => {
    expect(SandboxValue.safeParse('a;b, c').success).toBe(true);
    expect(SandboxValue.safeParse('x'.repeat(200)).success).toBe(true);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'refuses the number %s',
    (value) => {
      expect(SandboxSetIntent.safeParse({ ...sandboxSet, value }).success).toBe(false);
    },
  );

  it.each(['name', 'valueText', 'previousText'])('wants %s filled and not over 200', (field) => {
    expect(SandboxSetIntent.safeParse({ ...sandboxSet, [field]: '' }).success).toBe(false);
    expect(SandboxSetIntent.safeParse({ ...sandboxSet, [field]: '   ' }).success).toBe(false);
    expect(SandboxSetIntent.safeParse({ ...sandboxSet, [field]: 'x'.repeat(201) }).success).toBe(
      false,
    );
  });

  it('refuses a field that does not belong and one that is missing', () => {
    expect(SandboxSetIntent.safeParse({ ...sandboxSet, extra: 1 }).success).toBe(false);
    const without: Record<string, unknown> = { ...sandboxSet };
    delete without.expectedPrevious;

    expect(SandboxSetIntent.safeParse(without).success).toBe(false);
  });
});

describe('targetOf and titleOf', () => {
  it('is the Workshop item, for both intents of a mod', () => {
    expect(targetOf(ChangeIntent.parse(install))).toBe('mod:1111111111');
    expect(targetOf(ChangeIntent.parse(remove))).toBe('mod:1111111111');
  });

  it('is the option itself, for sandbox.set', () => {
    expect(targetOf(ChangeIntent.parse(sandboxSet))).toBe(
      'sandbox:ZombieConfig.PopulationMultiplier',
    );
  });

  it('is the title of the mod or the name of the option', () => {
    expect(titleOf(ChangeIntent.parse(install))).toBe('Example mod');
    expect(titleOf(ChangeIntent.parse(remove))).toBe('Example mod');
    expect(titleOf(ChangeIntent.parse(sandboxSet))).toBe('Multiplicador de população');
  });
});

describe('states and keys', () => {
  it('has the five states of a set, with applying among them', () => {
    expect(CHANGE_SET_STATUSES).toEqual([
      'pending',
      'applying',
      'applied',
      'discarded',
      'rolled_back',
    ]);
  });

  it('keeps the value before and the one written for a key', () => {
    const key = { file: 'serverIni', key: 'Mods', previous: 'a;b', applied: 'a;b;c' };

    expect(AppliedKey.parse(key)).toEqual(key);
    expect(AppliedKey.safeParse({ ...key, key: 'Password' }).success).toBe(false);
    expect(AppliedKey.safeParse({ ...key, file: 'sandboxVars' }).success).toBe(true);
    expect(AppliedKey.safeParse({ ...key, file: 'other' }).success).toBe(false);
  });

  it('takes any option path of the SandboxVars.lua, with the Lua literals', () => {
    const key = {
      file: 'sandboxVars',
      key: 'ZombieConfig.PopulationMultiplier',
      previous: '0.65',
      applied: '1.2',
    };

    expect(AppliedKey.parse(key)).toEqual(key);
    expect(AppliedKey.safeParse({ ...key, key: 'A.B.C.D' }).success).toBe(false);
    expect(AppliedKey.safeParse({ ...key, key: 'Mods' }).success).toBe(true);
  });

  it('names a key with no values, for the preview of the undo', () => {
    expect(AppliedKeyRef.safeParse({ file: 'serverIni', key: 'Map' }).success).toBe(true);
    expect(AppliedKeyRef.safeParse({ file: 'sandboxVars', key: 'Zombies' }).success).toBe(true);
    expect(AppliedKeyRef.safeParse({ file: 'serverIni', key: 'Zombies' }).success).toBe(false);
    expect(AppliedKeyRef.safeParse({ file: 'other', key: 'Map' }).success).toBe(false);
  });

  it('knows the warnings of the order of the mods', () => {
    expect(ChangeWarning.parse({ code: 'DEPENDENCY_MISSING', modId: 'a', dependsOn: 'b' })).toEqual(
      { code: 'DEPENDENCY_MISSING', modId: 'a', dependsOn: 'b' },
    );
    expect(ChangeWarning.parse({ code: 'BASE_MAP_MISSING' })).toEqual({ code: 'BASE_MAP_MISSING' });
    expect(ChangeWarning.parse({ code: 'POPULATION_RULE_UNKNOWN' })).toEqual({
      code: 'POPULATION_RULE_UNKNOWN',
    });
    expect(ChangeWarning.safeParse({ code: 'OTHER' }).success).toBe(false);
  });

  it('carries the authors of the pending changes of other people', () => {
    const warning = {
      code: 'OTHER_USER_PENDING',
      authors: [{ kind: 'user', id: 2, name: 'Bia' }],
    };

    expect(ChangeWarning.parse(warning)).toEqual(warning);
    expect(ChangeWarning.safeParse({ code: 'OTHER_USER_PENDING', authors: [] }).success).toBe(
      false,
    );
    expect(ChangeWarning.safeParse({ code: 'OTHER_USER_PENDING' }).success).toBe(false);
  });
});
