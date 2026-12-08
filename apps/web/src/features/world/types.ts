import type { Author } from '@dz/shared';

// The shape of what the Mundo screen shows. It lives here until the world API (E12) exists; then
// it moves to @dz/shared as a Zod schema and the sample repository keeps returning it.

// Lists, whole numbers, decimals and texts are written as the person sees them ("1,00"); a
// yes-or-no option is a boolean.
export type SettingValue = string | boolean;

export type SettingKind = 'enum' | 'bool' | 'int' | 'float' | 'text' | 'locked';

export interface SettingChoice {
  value: string;
  label: string;
}

export interface WorldSetting {
  // The key of the game's file ("ZombieConfig.PopulationMultiplier"): shown, and what identifies it.
  key: string;
  name: string;
  // What changes in practice, in one sentence. A mod option may come without one.
  help?: string;
  kind: SettingKind;
  value: SettingValue;
  default: SettingValue;
  choices?: SettingChoice[];
  min?: number;
  max?: number;
  unit?: string;
  placeholder?: string;
  // The line under a text field ("Separados por ponto e vírgula").
  hint?: string;
  // "Não recomendado mudar".
  caution?: boolean;
  // A note that says how this option relates to another ("Mudar também muda...").
  link?: string;
  // Picking a value here sets another option: the multiplier follows the population.
  drives?: { key: string; values: Record<string, string> };
  // The same relation seen from the other option.
  drivenBy?: { key: string; name: string; exceptValue: string };
  modifiedBy?: Author;
}

export interface WorldGroup {
  // The mod a group of options belongs to; the other categories have a single unnamed group.
  name?: string;
  abbr?: string;
  workshopId?: string;
  settings: WorldSetting[];
  // Shown in place of the options of a mod that has none yet.
  emptyNote?: string;
}

export interface WorldCategory {
  id: string;
  name: string;
  // How many options the game has in it: the groups below may show only some.
  count: number;
  note?: string;
  groups: WorldGroup[];
}

// Another administrator saved an option after this person opened the page.
export interface WorldConflict {
  key: string;
  author: Author;
  value: string;
  minutesAgo: number;
}

export interface WorldCatalog {
  categories: WorldCategory[];
  conflicts: WorldConflict[];
  // The administrators who see who changed each option.
  administrators: string[];
}
