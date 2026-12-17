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

// How many options each category has in the real SandboxVars.lua of the game (Build 42), by the
// map of the pages of the Sandbox menu. The design had other numbers (it was a draft); this is the
// count of the file, confirmed in E12-01.
const EXPECTED_COUNTS: Record<WorldCategoryId, number> = {
  'zombie-population': 20,
  'zombie-behavior': 29,
  time: 11,
  nature: 39,
  utilities: 12,
  loot: 45,
  xp: 39,
  character: 26,
  combat: 9,
  vehicles: 21,
  building: 4,
  'meta-events': 7,
  'world-map': 7,
  mods: 60,
  system: 1,
};

// In the order of the screen, which is the order of WORLD_CATEGORY_IDS. The names and notes are the
// ones of @dz/shared, which the web reads too.
export const CATEGORIES: readonly CatalogCategory[] = WORLD_CATEGORY_INFO.map((info) => ({
  ...info,
  expectedCount: EXPECTED_COUNTS[info.id],
}));

export const categoryOf = (id: WorldCategoryId): CatalogCategory | undefined =>
  CATEGORIES.find((category) => category.id === id);
