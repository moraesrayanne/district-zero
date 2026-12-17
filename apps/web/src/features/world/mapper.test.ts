import { describe, expect, it } from 'vitest';

import { settingsOf } from './logic';
import { formatNumber, toCatalog, toWireChanges } from './mapper';
import { worldFixture } from './test/fixture';
import type { WorldSetting } from './types';

const settings = settingsOf(toCatalog(worldFixture()).categories);
const find = (key: string): WorldSetting => {
  const setting = settings.find((candidate) => candidate.key === key);
  if (!setting) throw new Error(`Missing option ${key}`);
  return setting;
};

describe('formatNumber', () => {
  it('writes a decimal with the comma and at least two places', () => {
    expect(formatNumber(1.0, false)).toBe('1,00');
    expect(formatNumber(0.65, false)).toBe('0,65');
    expect(formatNumber(1234.5, false)).toBe('1234,50');
  });

  it('keeps every digit a decimal has and writes a whole number plain', () => {
    expect(formatNumber(0.123456, false)).toBe('0,123456');
    expect(formatNumber(5000, true)).toBe('5000');
  });
});

describe('toCatalog', () => {
  it('turns the raw values into what the person reads', () => {
    expect(find('ZombieConfig.PopulationMultiplier')).toMatchObject({
      kind: 'float',
      value: '1,00',
      default: '1,00',
    });
    expect(find('ZombieConfig.ZombiesCountBeforeDelete')).toMatchObject({
      kind: 'int',
      value: '300',
    });
    expect(find('AllowExteriorGenerator')).toMatchObject({ kind: 'bool', value: true });
  });

  it('keeps the number of a list as the value and its label as the choice', () => {
    const night = find('NightLength');

    expect(night.value).toBe('2');
    expect(night.choices).toContainEqual({ value: '3', label: 'Longa' });
  });

  it('ties the population to its multiplier in the text of the screen', () => {
    expect(find('Zombies').drives).toEqual({
      key: 'ZombieConfig.PopulationMultiplier',
      values: { '1': '4,00', '2': '3,00', '3': '2,00', '4': '1,00', '5': '0,50', '6': '0,00' },
    });
    expect(find('Zombies').link).toContain('Multiplicador de população');
    expect(find('ZombieConfig.PopulationMultiplier').drivenBy).toMatchObject({
      key: 'Zombies',
      exceptValue: '4',
    });
  });

  it('shows a read-only option as locked, with the reason and no default', () => {
    expect(find('VERSION')).toMatchObject({
      kind: 'locked',
      value: '6',
      default: undefined,
      readOnlyReason: 'Escrita pelo jogo, o painel só mostra.',
    });
  });

  it('carries the pending change, the last author and the missing description', () => {
    expect(find('DayLength').pending?.author).toMatchObject({ name: 'Jack' });
    expect(find('NightLength').modifiedBy).toMatchObject({ name: 'Ray' });
    expect(find('SomeMod.HiddenSwitch').undescribed).toBe(true);
    expect(find('Map').default).toBeUndefined();
  });

  it('keeps the count, the note and the groups of each category', () => {
    const { categories } = toCatalog(worldFixture());
    const mods = categories.find(({ id }) => id === 'mods');

    expect(categories).toHaveLength(15);
    expect(categories.reduce((sum, { count }) => sum + count, 0)).toBe(330);
    expect(mods?.note).toBe('Um grupo por mod instalado');
    expect(mods?.groups.map(({ abbr }) => abbr)).toEqual(['SRJ', 'ICO']);
  });
});

describe('toWireChanges', () => {
  it('sends each kind as the file has it', () => {
    const changes = toWireChanges(settings, {
      Zombies: '3',
      'ZombieConfig.PopulationMultiplier': '2,00',
      'ZombieConfig.ZombiesCountBeforeDelete': '1.200',
      AllowExteriorGenerator: false,
      Map: 'Muldraugh, KY;Riverside, KY',
    });

    expect(changes).toEqual([
      { key: 'Zombies', value: 3 },
      { key: 'ZombieConfig.PopulationMultiplier', value: 2 },
      { key: 'ZombieConfig.ZombiesCountBeforeDelete', value: 1200 },
      { key: 'AllowExteriorGenerator', value: false },
      { key: 'Map', value: 'Muldraugh, KY;Riverside, KY' },
    ]);
  });

  it('round-trips a decimal without losing digits', () => {
    const text = formatNumber(0.123456, false);

    expect(toWireChanges(settings, { RollsMultiplier: text })).toEqual([
      { key: 'RollsMultiplier', value: 0.123456 },
    ]);
  });

  it('leaves out a read-only option, an unknown key and a number that cannot be read', () => {
    expect(
      toWireChanges(settings, { VERSION: '7', NoSuchOption: 'x', RollsMultiplier: 'abc' }),
    ).toEqual([]);
  });
});
