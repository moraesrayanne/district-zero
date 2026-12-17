import { describe, expect, it } from 'vitest';

import {
  applyEdit,
  describeEdits,
  formatValue,
  isChanged,
  matchesQuery,
  numberError,
  plural,
  rangeText,
  settingsOf,
  visibleGroups,
} from './logic';
import { toCatalog } from './mapper';
import { worldFixture } from './test/fixture';
import type { WorldSetting } from './types';

const categories = toCatalog(worldFixture()).categories;
const settings = settingsOf(categories);
const find = (key: string): WorldSetting => {
  const setting = settings.find((candidate) => candidate.key === key);
  if (!setting) throw new Error(`Missing sample option ${key}`);
  return setting;
};
const saved = (setting: WorldSetting) => setting.value;

describe('isChanged', () => {
  it('compares with the default of the game', () => {
    expect(isChanged(find('Zombies'), '4')).toBe(false);
    expect(isChanged(find('Zombies'), '3')).toBe(true);
    expect(isChanged(find('AllowExteriorGenerator'), false)).toBe(true);
  });

  it('is never changed when the option has no default', () => {
    expect(isChanged(find('Map'), 'Outro mapa')).toBe(false);
  });

  it('never marks a read-only option', () => {
    const locked = settings.find((setting) => setting.kind === 'locked');

    expect(locked).toBeDefined();
    expect(isChanged(locked as WorldSetting, 'qualquer coisa')).toBe(false);
  });
});

describe('formatValue and rangeText', () => {
  it('writes yes-or-no, units and ranges the way the design does', () => {
    expect(formatValue(find('AllowExteriorGenerator'), true)).toBe('Sim');
    expect(formatValue(find('AllowExteriorGenerator'), false)).toBe('Não');
    expect(formatValue(find('ZombieConfig.ZombiesCountBeforeDelete'), '300')).toBe('300 zumbis');
    expect(formatValue(find('Zombies'), '3')).toBe('Alta');
    expect(rangeText(find('ZombieConfig.ZombiesCountBeforeDelete'))).toBe('Entre 0 e 5.000');
    expect(rangeText(find('ZombieConfig.PopulationMultiplier'))).toBe('Entre 0,00 e 4,00');
  });
});

describe('numberError', () => {
  const limit = find('ZombieConfig.ZombiesCountBeforeDelete');
  const multiplier = find('ZombieConfig.PopulationMultiplier');

  it('accepts a value inside the range', () => {
    expect(numberError(limit, '4999')).toBeNull();
    expect(numberError(multiplier, '2,5')).toBeNull();
  });

  it('points at the range when the value is outside it or not a number', () => {
    expect(numberError(limit, '6000')).toBe('Use um valor entre 0 e 5.000.');
    expect(numberError(limit, '')).toBe('Use um valor entre 0 e 5.000.');
    expect(numberError(multiplier, '4,01')).toBe('Use um valor entre 0,00 e 4,00.');
  });

  it('asks for a whole number when a decimal is typed in a whole option', () => {
    expect(numberError(limit, '12,5')).toBe('Use um número inteiro.');
  });
});

describe('applyEdit', () => {
  it('moves the option tied to the one changed', () => {
    const edits = applyEdit(settings, saved, {}, 'Zombies', '3');

    expect(edits).toEqual({ Zombies: '3', 'ZombieConfig.PopulationMultiplier': '2,00' });
  });

  it('forgets an edit that puts the saved value back', () => {
    const edits = applyEdit(settings, saved, { Zombies: '3' }, 'Zombies', '4');

    expect(edits.Zombies).toBeUndefined();
  });

  it('ignores a key that does not exist', () => {
    const before = { Zombies: '3' };

    expect(applyEdit(settings, saved, before, 'NoSuchOption', 'x')).toBe(before);
  });
});

describe('describeEdits', () => {
  it('lists each edit with the value before and after', () => {
    const diff = describeEdits(settings, saved, { AllowExteriorGenerator: false });

    expect(diff).toEqual([
      {
        key: 'AllowExteriorGenerator',
        name: 'Gerador do lado de fora',
        before: 'Sim',
        after: 'Não',
        linked: false,
      },
    ]);
  });
});

describe('matchesQuery', () => {
  const setting = find('Helicopter');

  it('looks in the name, the key and the help, ignoring case', () => {
    expect(matchesQuery(setting, 'HELICÓPTERO')).toBe(true);
    expect(matchesQuery(setting, 'helicopter')).toBe(true);
    expect(matchesQuery(setting, 'atraindo zumbis')).toBe(true);
    expect(matchesQuery(setting, 'radiação')).toBe(false);
  });

  it('matches everything when the text is blank', () => {
    expect(matchesQuery(setting, '   ')).toBe(true);
  });
});

describe('visibleGroups', () => {
  const mods = categories.find((category) => category.id === 'mods');

  it('keeps the note of a mod with no options only while nothing is filtered', () => {
    expect(mods).toBeDefined();
    const category = mods as NonNullable<typeof mods>;
    const none = () => false;

    expect(visibleGroups(category, none, false).some((group) => group.emptyNote)).toBe(true);
    expect(visibleGroups(category, none, true)).toEqual([]);
  });
});

describe('plural', () => {
  it('uses the singular only for one', () => {
    expect(plural(1, 'opção', 'opções')).toBe('1 opção');
    expect(plural(0, 'opção', 'opções')).toBe('0 opções');
    expect(plural(330, 'opção', 'opções')).toBe('330 opções');
  });
});
