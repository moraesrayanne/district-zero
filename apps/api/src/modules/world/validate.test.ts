import { describe, expect, it } from 'vitest';
import { readSandboxVars } from '../../core/lua';
import { readLuaSample } from '../../test-support/lua-samples';
import { errorOf, validateChanges, type RequestedChange } from './index';

const entries = readSandboxVars(readLuaSample('sandbox-vars.lua'));

const check = (...requested: RequestedChange[]) => validateChanges(requested, entries);
const reasons = (...requested: RequestedChange[]) => check(...requested).map((p) => p.reason);
const one = (key: string, value: RequestedChange['value']) => reasons({ key, value });

describe('validateChanges: what passes', () => {
  it('accepts a good value of each type, inside the limits and the list', () => {
    expect(
      check(
        { key: 'Zombies', value: 2 },
        { key: 'ZombieMigrate', value: false },
        { key: 'ZombieConfig.PopulationPeakDay', value: 365 },
        { key: 'ZombieConfig.PopulationPeakDay', value: 1 },
        { key: 'FoodLootNew', value: 0.125 },
        { key: 'FoodLootNew', value: 4 },
        { key: 'LootItemRemovalList', value: 'Base.Axe; Base.Hammer' },
        { key: 'DaysForRottenFoodRemoval', value: 30 },
      ),
    ).toEqual([]);
  });

  it('accepts nothing to check', () => {
    expect(check()).toEqual([]);
  });
});

describe('validateChanges: one problem of each kind', () => {
  it('type: a value of another type, or a number that is not finite or not whole', () => {
    expect(one('ZombieConfig.PopulationPeakDay', '28')).toEqual(['type']);
    expect(one('ZombieMigrate', 1)).toEqual(['type']);
    expect(one('LootItemRemovalList', 5)).toEqual(['type']);
    expect(one('FoodLootNew', Number.NaN)).toEqual(['type']);
    expect(one('FoodLootNew', Number.POSITIVE_INFINITY)).toEqual(['type']);
    expect(one('ZombieConfig.PopulationPeakDay', 28.5)).toEqual(['type']);
  });

  it('min and max: outside the limits of the comment', () => {
    expect(one('ZombieConfig.PopulationPeakDay', 0)).toEqual(['min']);
    expect(one('ZombieConfig.PopulationPeakDay', 366)).toEqual(['max']);
    expect(one('FoodLootNew', -0.5)).toEqual(['min']);
    expect(one('FoodLootNew', 4.001)).toEqual(['max']);
  });

  it('choice: a number that is not in the list, or is not whole', () => {
    expect(one('Zombies', 0)).toEqual(['choice']);
    expect(one('Zombies', 7)).toEqual(['choice']);
    expect(one('Zombies', 2.5)).toEqual(['choice']);
    expect(one('Zombies', -1)).toEqual(['choice']);
  });

  it('decimals: more than three places, never rounded to fit', () => {
    expect(one('FoodLootNew', 1.2345)).toEqual(['decimals']);
    expect(one('FoodLootNew', 0.1 + 0.2)).toEqual(['decimals']);
    expect(one('FoodLootNew', 1.234)).toEqual([]);
  });

  it('text: a character that could break the file, or too long', () => {
    for (const value of ['a"b', 'a\\b', 'a\nb', 'a -- b', 'a]]b', 'x'.repeat(201)]) {
      expect(one('LootItemRemovalList', value)).toEqual(['text']);
    }
  });

  it('unknown: a key that the file does not have, even if the catalog has it', () => {
    expect(one('NotInTheFile', 1)).toEqual(['unknown']);
    expect(one('ZombieConfig.Nope', 1)).toEqual(['unknown']);
    expect(one('ZombieConfig', 1)).toEqual(['unknown']);
  });

  it('read-only: the VERSION, with the same value and with another', () => {
    expect(one('VERSION', 6)).toEqual(['read-only']);
    expect(one('VERSION', 7)).toEqual(['read-only']);
    expect(one('VERSION', 'x')).toEqual(['read-only']);
  });
});

describe('validateChanges: a whole request', () => {
  it('gives every problem together, each with its key', () => {
    expect(
      check(
        { key: 'Zombies', value: 9 },
        { key: 'ZombieMigrate', value: true },
        { key: 'ZombieConfig.PopulationPeakDay', value: 999 },
        { key: 'Nope', value: 1 },
        { key: 'VERSION', value: 6 },
      ),
    ).toEqual([
      { key: 'Zombies', reason: 'choice' },
      { key: 'ZombieConfig.PopulationPeakDay', reason: 'max' },
      { key: 'Nope', reason: 'unknown' },
      { key: 'VERSION', reason: 'read-only' },
    ]);
  });

  it('does not let the rest of the request through when the VERSION is in it', () => {
    const problems = check({ key: 'Zombies', value: 2 }, { key: 'VERSION', value: 6 });
    expect(problems).toEqual([{ key: 'VERSION', reason: 'read-only' }]);
    expect(errorOf(problems)?.code).toBe('SETTING_READ_ONLY');
  });
});

describe('validateChanges: an option of a mod without a comment', () => {
  it('only has its type, and no limits', () => {
    expect(one('ExampleMod.EnableExtras', false)).toEqual([]);
    expect(one('ExampleMod.EnableExtras', 'no')).toEqual(['type']);
    expect(one('ExampleLib.Quantity', 500_000)).toEqual([]);
    expect(one('ExampleLib.Quantity', 1.5)).toEqual(['type']);
    expect(one('ExampleLib.Quantity', Number.NaN)).toEqual(['type']);
    expect(one('ExampleLib.Factor', 99.5)).toEqual([]);
    expect(one('ExampleLib.Factor', 1.2345)).toEqual(['decimals']);
    expect(one('ExampleLib.Label', 'abc')).toEqual([]);
    expect(one('ExampleLib.Label', 'a"b')).toEqual(['text']);
    expect(one('ExampleLib.Label', true)).toEqual(['type']);
  });
});

describe('errorOf', () => {
  it('is nothing for no problem', () => {
    expect(errorOf([])).toBeUndefined();
  });

  it('says SETTING_VALUE_INVALID with the key and the reason of each, never a value', () => {
    const error = errorOf(check({ key: 'LootItemRemovalList', value: 'senha"senha-senha' }));
    expect(error?.code).toBe('SETTING_VALUE_INVALID');
    expect(error?.details).toEqual({ problems: [{ key: 'LootItemRemovalList', reason: 'text' }] });
    expect(JSON.stringify([error?.message, error?.details])).not.toContain('senha');
  });

  it('says SETTING_UNKNOWN before the value problems, and SETTING_READ_ONLY before both', () => {
    const value = check({ key: 'Zombies', value: 9 }, { key: 'Nope', value: 1 });
    expect(errorOf(value)?.code).toBe('SETTING_UNKNOWN');
    expect(errorOf(value)?.details).toEqual({ keys: ['Nope'] });
    const all = check(
      { key: 'Zombies', value: 9 },
      { key: 'Nope', value: 1 },
      { key: 'VERSION', value: 6 },
    );
    expect(errorOf(all)?.code).toBe('SETTING_READ_ONLY');
    expect(errorOf(all)?.details).toEqual({ keys: ['VERSION'] });
  });
});
