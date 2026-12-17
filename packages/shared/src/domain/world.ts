import { z } from 'zod';
import { Author } from './author';
import { SandboxKey, WorkshopId } from './changes';

// The contract of the Mundo screen: what the API says about each option of the SandboxVars.lua.
// The values are raw (the number of a list, a decimal as a number, a boolean); writing them in
// Portuguese ("1,00", "Normal") is the job of the web app, with `choices` and `unit`.

export const SETTING_KINDS = ['enum', 'bool', 'int', 'float', 'text'] as const;
export const SettingKind = z.enum(SETTING_KINDS);
export type SettingKind = z.infer<typeof SettingKind>;

// The value as it is in the file. What the person sends is stricter (`SandboxValue`).
export const SettingValue = z.union([z.number(), z.boolean(), z.string()]);
export type SettingValue = z.infer<typeof SettingValue>;

// The order of the screen. The categories are the catalog's, not the file's.
export const WORLD_CATEGORY_IDS = [
  'zombie-population',
  'zombie-behavior',
  'time',
  'nature',
  'utilities',
  'loot',
  'xp',
  'character',
  'combat',
  'vehicles',
  'building',
  'meta-events',
  'world-map',
  'mods',
  'system',
] as const;
export const WorldCategoryId = z.enum(WORLD_CATEGORY_IDS);
export type WorldCategoryId = z.infer<typeof WorldCategoryId>;

// The names and the notes of the categories, in the order of the screen: the API and the web read
// the same list, so the menu is there while the options are still loading and the two never differ.
export const WORLD_CATEGORY_INFO: readonly {
  id: WorldCategoryId;
  name: string;
  note?: string;
}[] = [
  { id: 'zombie-population', name: 'População de zumbis' },
  { id: 'zombie-behavior', name: 'Zumbis (comportamento)' },
  { id: 'time', name: 'Tempo e calendário' },
  { id: 'nature', name: 'Clima e natureza' },
  { id: 'utilities', name: 'Eletricidade e água' },
  { id: 'loot', name: 'Loot' },
  { id: 'xp', name: 'XP e progressão' },
  { id: 'character', name: 'Personagem e sobrevivência' },
  { id: 'combat', name: 'Combate' },
  { id: 'vehicles', name: 'Veículos' },
  { id: 'building', name: 'Construção' },
  { id: 'meta-events', name: 'Metaeventos e mundo' },
  { id: 'world-map', name: 'Mundo e mapa' },
  { id: 'mods', name: 'Mods', note: 'Um grupo por mod instalado' },
  {
    id: 'system',
    name: 'Sistema (somente leitura)',
    note: 'Controlado pelo jogo. Mostrado para consulta.',
  },
];

// What the game writes in a list: the number goes to the file, the label is what the person reads.
export const SettingChoice = z.strictObject({
  value: z.number().int(),
  label: z.string().min(1),
});
export type SettingChoice = z.infer<typeof SettingChoice>;

// A change of this option that waits for the next cycle.
export const PendingSetting = z.strictObject({
  changeId: z.number().int().positive(),
  value: SettingValue,
  author: Author,
  createdAt: z.iso.datetime(),
});
export type PendingSetting = z.infer<typeof PendingSetting>;

export const WorldSetting = z.strictObject({
  // The path in the file ("ZombieConfig.PopulationMultiplier"): shown, and what identifies it.
  key: SandboxKey,
  name: z.string().min(1),
  // What changes in practice, in one sentence. A mod option may come without one.
  help: z.string().optional(),
  kind: SettingKind,
  value: SettingValue,
  // Only where the game or the catalog knows it.
  default: SettingValue.optional(),
  choices: z.array(SettingChoice).min(1).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  unit: z.string().optional(),
  // The line under a text field.
  hint: z.string().optional(),
  // "Não recomendado mudar".
  caution: z.boolean().optional(),
  // A property, not a kind: `VERSION` stays `int`, with the reason.
  readOnly: z.strictObject({ reason: z.string().min(1) }).optional(),
  // Picking a value here sets another option: the key of the other and, for each value of this
  // one (as text), the value it gets.
  drives: z.strictObject({ key: SandboxKey, values: z.record(z.string(), z.number()) }).optional(),
  // The same relation seen from the other option; `exceptValue` is the value of the driver at
  // which this option is not set for the person.
  drivenBy: z
    .strictObject({ key: SandboxKey, name: z.string().min(1), exceptValue: SettingValue })
    .optional(),
  // The file has the option and the catalog does not: the screen uses a fallback text.
  undescribed: z.boolean().optional(),
  pending: PendingSetting.optional(),
  lastChange: z.strictObject({ author: Author, at: z.iso.datetime() }).optional(),
});
export type WorldSetting = z.infer<typeof WorldSetting>;

export const WorldGroup = z.strictObject({
  // The mod a group of options belongs to; the other categories have a single unnamed group.
  name: z.string().min(1).optional(),
  abbr: z.string().min(1).optional(),
  workshopId: WorkshopId.optional(),
  // Shown in place of the options of a mod that has none yet.
  emptyNote: z.string().min(1).optional(),
  settings: z.array(WorldSetting),
});
export type WorldGroup = z.infer<typeof WorldGroup>;

export const WorldCategory = z.strictObject({
  id: WorldCategoryId,
  name: z.string().min(1),
  // How many options the game has in it.
  count: z.number().int().nonnegative(),
  note: z.string().min(1).optional(),
  groups: z.array(WorldGroup),
});
export type WorldCategory = z.infer<typeof WorldCategory>;
