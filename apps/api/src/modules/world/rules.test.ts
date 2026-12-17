import { describe, expect, it } from 'vitest';
import { readSandboxVars } from '../../core/lua';
import { readLuaSample } from '../../test-support/lua-samples';
import {
  expandChanges,
  MULTIPLIER_KEY,
  POPULATION_MULTIPLIERS,
  WORLD_RULES,
  type RequestedChange,
} from './index';

const SAMPLE = readLuaSample('sandbox-vars.lua');
const entries = readSandboxVars(SAMPLE);

describe('the rules of the options', () => {
  it('make only the VERSION read only, with the reason', () => {
    expect(WORLD_RULES.readOnlyOf('VERSION')).toEqual({ reason: 'Controlado pelo jogo.' });
    for (const item of entries.filter((entry) => entry.path !== 'VERSION')) {
      expect(WORLD_RULES.readOnlyOf(item.path)).toBeUndefined();
    }
    expect(WORLD_RULES.readOnlyOf('toString')).toBeUndefined();
  });

  it('say that the population sets the multiplier, and the multiplier follows it', () => {
    expect(WORLD_RULES.drivesOf('Zombies')).toEqual({
      key: MULTIPLIER_KEY,
      values: { '1': 2.5, '2': 1.6, '3': 1.2, '4': 0.65, '5': 0.15, '6': 0 },
    });
    expect(WORLD_RULES.drivenByOf(MULTIPLIER_KEY)).toEqual({ key: 'Zombies', exceptValue: 4 });
    expect(WORLD_RULES.drivesOf(MULTIPLIER_KEY)).toBeUndefined();
    expect(WORLD_RULES.drivenByOf('Zombies')).toBeUndefined();
  });
});

describe('expandChanges', () => {
  const population = (value: number): RequestedChange => ({ key: 'Zombies', value });

  it.each(Object.entries(POPULATION_MULTIPLIERS).filter(([value]) => value !== '4'))(
    'adds the multiplier of the table when the population becomes %s',
    (value, multiplier) => {
      const result = expandChanges([population(Number(value))], entries);

      expect(result.changes).toEqual([
        population(Number(value)),
        { key: MULTIPLIER_KEY, value: multiplier },
      ]);
      expect(result.derived).toEqual([MULTIPLIER_KEY]);
      expect(result.warnings).toEqual([]);
    },
  );

  it('keeps the value the person chose when the request has both', () => {
    const asked = [population(2), { key: MULTIPLIER_KEY, value: 3 }];

    const result = expandChanges(asked, entries);

    expect(result.changes).toEqual(asked);
    expect(result.derived).toEqual([]);
  });

  it('derives nothing when the population does not change', () => {
    const result = expandChanges([population(4)], entries);
    expect(result.changes).toEqual([population(4)]);
    expect(result.derived).toEqual([]);
  });

  it('derives nothing when the multiplier already has the value of the table', () => {
    const text = SAMPLE.replace('Zombies = 4,', 'Zombies = 5,');
    const result = expandChanges([population(4)], readSandboxVars(text));
    expect(result.derived).toEqual([]);
    expect(result.changes).toEqual([population(4)]);
  });

  it('leaves a request without the population as it is', () => {
    const asked = [{ key: 'ZombieMigrate', value: false }];
    expect(expandChanges(asked, entries)).toEqual({ changes: asked, derived: [], warnings: [] });
  });

  it('warns, and derives nothing, for a value of the list that the table does not know', () => {
    const result = expandChanges([population(7)], entries);

    expect(result.changes).toEqual([population(7)]);
    expect(result.derived).toEqual([]);
    expect(result.warnings).toEqual([{ code: 'POPULATION_RULE_UNKNOWN' }]);
  });

  it('does not touch the list that it was given', () => {
    const asked = [population(2)];
    expandChanges(asked, entries);
    expect(asked).toEqual([population(2)]);
  });
});
