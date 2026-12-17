import type { Author } from '@dz/shared';

// The shape of what the Mundo screen shows. The API speaks in raw values (the number of a list, a
// decimal as a number); `mapper.ts` turns them into what the person reads, and back.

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
  // Only where the game or the catalog knows it: without one the option is never "alterada".
  default?: SettingValue;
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
  // Someone saved a change of this option that waits for the next time the game starts.
  pending?: { changeId: number; author: Author; value: SettingValue; at: string };
  // Why the option is read only (kind `locked`): shown next to the lock.
  readOnlyReason?: string;
  // The file has it and the catalog does not: the help is the fallback text, shown discreetly.
  undescribed?: boolean;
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

// Another person has a change waiting on an option this person has edited. It comes from the
// `pending` of the option, never from a name: who is "another" is a matter of the user id.
export interface WorldConflict {
  key: string;
  name: string;
  author: Author;
  // The value they left, written as the person reads it ("Longa", "2,00 ×").
  value: string;
  at: string;
}

export interface WorldCatalog {
  categories: WorldCategory[];
}
