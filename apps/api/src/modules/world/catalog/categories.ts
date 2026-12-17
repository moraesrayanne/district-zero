import { WORLD_CATEGORY_INFO, type WorldCategoryId } from '@dz/shared';

export interface CatalogCategory {
  id: WorldCategoryId;
  name: string;
  // The line under the name of the category on the screen.
  note?: string;
  // How many options the category has: the count of the design (screen Mundo). The tasks that
  // write the texts of a category (E12-08 to E12-11, E12-23) confirm it with the real file and
  // fix the number here when it differs; the Mods category will be bigger (the spike counted 60
  // options in the six mods).
  expectedCount: number;
}

// How many options each category has on the design of the screen Mundo.
const EXPECTED_COUNTS: Record<WorldCategoryId, number> = {
  'zombie-population': 18,
  'zombie-behavior': 24,
  time: 14,
  nature: 22,
  utilities: 8,
  loot: 41,
  xp: 16,
  character: 38,
  combat: 21,
  vehicles: 19,
  building: 17,
  'meta-events': 23,
  'world-map': 27,
  mods: 31,
  system: 11,
};

// In the order of the screen, which is the order of WORLD_CATEGORY_IDS. The names and notes are the
// ones of @dz/shared, which the web reads too.
export const CATEGORIES: readonly CatalogCategory[] = WORLD_CATEGORY_INFO.map((info) => ({
  ...info,
  expectedCount: EXPECTED_COUNTS[info.id],
}));

export const categoryOf = (id: WorldCategoryId): CatalogCategory | undefined =>
  CATEGORIES.find((category) => category.id === id);
