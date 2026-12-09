import { describe, expect, it } from 'vitest';
import {
  AppliedKey,
  ChangeIntent,
  ChangeWarning,
  CHANGE_SET_STATUSES,
  targetOf,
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

describe('ChangeIntent', () => {
  it('accepts the two formats', () => {
    expect(ChangeIntent.parse(install)).toEqual(install);
    expect(ChangeIntent.parse(remove)).toEqual(remove);
  });

  it('refuses a type it does not know, until the F2 adds sandbox.set', () => {
    expect(ChangeIntent.safeParse({ ...install, type: 'sandbox.set' }).success).toBe(false);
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

describe('targetOf', () => {
  it('is the Workshop item, for both intents', () => {
    expect(targetOf(ChangeIntent.parse(install))).toBe('mod:1111111111');
    expect(targetOf(ChangeIntent.parse(remove))).toBe('mod:1111111111');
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
    expect(AppliedKey.safeParse({ ...key, file: 'sandboxVars' }).success).toBe(false);
  });

  it('knows the warnings of the order of the mods', () => {
    expect(ChangeWarning.parse({ code: 'DEPENDENCY_MISSING', modId: 'a', dependsOn: 'b' })).toEqual(
      { code: 'DEPENDENCY_MISSING', modId: 'a', dependsOn: 'b' },
    );
    expect(ChangeWarning.parse({ code: 'BASE_MAP_MISSING' })).toEqual({ code: 'BASE_MAP_MISSING' });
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
