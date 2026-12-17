import { type WorldCategoryId } from '@dz/shared';
import { type CatalogEntry } from '../types';
import { zombiePopulationEntries } from './zombie-population';
import { zombieBehaviorEntries } from './zombie-behavior';
import { timeEntries } from './time';
import { natureEntries } from './nature';
import { utilitiesEntries } from './utilities';
import { lootEntries } from './loot';
import { xpEntries } from './xp';
import { characterEntries } from './character';
import { combatEntries } from './combat';
import { vehiclesEntries } from './vehicles';
import { buildingEntries } from './building';
import { metaEventsEntries } from './meta-events';
import { worldMapEntries } from './world-map';
import { modsEntries } from './mods';
import { systemEntries } from './system';

// One file per category, so the pull request of each group of texts stays small. The integrity
// test checks that an entry is in the file of its own category.
export const ENTRIES_BY_CATEGORY: Record<WorldCategoryId, readonly CatalogEntry[]> = {
  'zombie-population': zombiePopulationEntries,
  'zombie-behavior': zombieBehaviorEntries,
  time: timeEntries,
  nature: natureEntries,
  utilities: utilitiesEntries,
  loot: lootEntries,
  xp: xpEntries,
  character: characterEntries,
  combat: combatEntries,
  vehicles: vehiclesEntries,
  building: buildingEntries,
  'meta-events': metaEventsEntries,
  'world-map': worldMapEntries,
  mods: modsEntries,
  system: systemEntries,
};
