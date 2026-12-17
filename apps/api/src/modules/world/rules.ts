import { type ChangeWarning } from '@dz/shared';
import { type LuaEntry } from '../../core/lua';
import { type WorldRules } from './ports';
import { type RequestedChange } from './validate';

export const POPULATION_KEY = 'Zombies';
export const MULTIPLIER_KEY = 'ZombieConfig.PopulationMultiplier';

// The options that the game controls, with the reason the screen shows. Only the VERSION, as the
// PRD says: the file of the game has no other option that is not meant to be changed.
const READ_ONLY = new Map([['VERSION', 'Controlado pelo jogo.']]);

// What the game does when the person picks a "População de zumbis": it sets the multiplier too
// (the comment of `Zombies` and the spike of #244). The keys are the numbers of the list.
export const POPULATION_MULTIPLIERS: Readonly<Record<number, number>> = {
  1: 2.5,
  2: 1.6,
  3: 1.2,
  4: 0.65,
  5: 0.15,
  6: 0,
};

// The value of `Zombies` ("Normal") at which the multiplier is the game default, so the screen
// does not say it was set along with the population.
const NORMAL_POPULATION = 4;

const asText = (table: Readonly<Record<number, number>>): Record<string, number> =>
  Object.fromEntries(Object.entries(table));

export const WORLD_RULES: WorldRules = {
  readOnlyOf: (key) => {
    const reason = READ_ONLY.get(key);
    return reason === undefined ? undefined : { reason };
  },
  drivesOf: (key) =>
    key === POPULATION_KEY
      ? { key: MULTIPLIER_KEY, values: asText(POPULATION_MULTIPLIERS) }
      : undefined,
  drivenByOf: (key) =>
    key === MULTIPLIER_KEY ? { key: POPULATION_KEY, exceptValue: NORMAL_POPULATION } : undefined,
};

export interface ExpandedChanges {
  // What was asked, plus the multiplier that goes with a new population.
  changes: RequestedChange[];
  // The keys that were added, not asked for.
  derived: string[];
  warnings: ChangeWarning[];
}

// Adds the multiplier that the game would set for a new `Zombies`. When the request has both, the
// value the person chose for the multiplier stands and nothing is derived. A population that is
// not changing, or whose multiplier is already the one of the table, derives nothing; a value of
// the list that the table does not know derives nothing and warns.
export function expandChanges(
  requested: readonly RequestedChange[],
  entries: readonly LuaEntry[],
): ExpandedChanges {
  const same: ExpandedChanges = { changes: [...requested], derived: [], warnings: [] };
  const population = requested.find((change) => change.key === POPULATION_KEY);
  if (population === undefined || typeof population.value !== 'number') return same;
  if (requested.some((change) => change.key === MULTIPLIER_KEY)) return same;

  const current = (key: string) => entries.find((entry) => entry.path === key)?.value;
  if (current(POPULATION_KEY) === population.value) return same;

  const multiplier = POPULATION_MULTIPLIERS[population.value];
  if (multiplier === undefined) return { ...same, warnings: [{ code: 'POPULATION_RULE_UNKNOWN' }] };
  if (current(MULTIPLIER_KEY) === multiplier) return same;

  return {
    changes: [...requested, { key: MULTIPLIER_KEY, value: multiplier }],
    derived: [MULTIPLIER_KEY],
    warnings: [],
  };
}
