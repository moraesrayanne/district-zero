import { CATEGORIES, fallbackFor, labelsOf, type Catalog, type CatalogEntry } from './catalog';
import { type SandboxOverview } from '../changes';
import { type LuaEntry } from '../../core/lua';
import {
  type SettingChoice,
  type SettingKind,
  type WorldCategory,
  type WorldGroup,
  type WorldSetting,
} from '@dz/shared';
import { type WorldRules } from './ports';

// The tables the game itself writes in the SandboxVars.lua; any other table belongs to a mod.
export const GAME_TABLES: readonly string[] = [
  'Basement',
  'Map',
  'ZombieLore',
  'ZombieConfig',
  'MultiplierConfig',
];

// A game option that the catalog does not know yet goes here, so no option is ever hidden.
export const NEW_OPTIONS_GROUP = 'Opções novas do jogo';
const NEW_OPTIONS_CATEGORY = 'world-map';

function kindOf(entry: LuaEntry): SettingKind {
  if (entry.kind === 'boolean') return 'bool';
  if (entry.kind === 'string') return 'text';
  if (entry.meta.choices !== undefined) return 'enum';
  return entry.meta.type === 'decimal' ? 'float' : 'int';
}

function choicesOf(entry: LuaEntry, described: CatalogEntry | undefined): SettingChoice[] {
  const choices = entry.meta.choices;
  if (choices === undefined) return [];
  const labels = described === undefined ? undefined : labelsOf(described);
  const result = choices.map(({ value, text }) => ({ value, label: labels?.[value] ?? text }));

  // A value written by hand that the list does not have stays visible and editable.
  const raw = entry.kind === 'number' ? entry.value : undefined;
  if (raw !== undefined && Number.isInteger(raw) && !result.some(({ value }) => value === raw)) {
    result.push({ value: raw, label: `Valor fora da lista (${raw})` });
  }
  return result;
}

// What the game or the catalog asks the person not to change. A single choice that is "not
// recommended" is not a warning about the whole option.
function isCautious(entry: LuaEntry, described: CatalogEntry | undefined): boolean {
  if (described?.caution === true) return true;
  return entry.meta.warnings.some((warning) => warning.code !== 'LABEL_NOT_RECOMMENDED');
}

function settingOf(
  entry: LuaEntry,
  catalog: Catalog,
  overview: SandboxOverview,
  rules: WorldRules,
): WorldSetting {
  const described = catalog.entryOf(entry.path);
  const text = described ?? { ...fallbackFor(entry.path), unit: undefined, hint: undefined };
  const kind = kindOf(entry);
  const choices = kind === 'enum' ? choicesOf(entry, described) : [];
  const readOnly = rules.readOnlyOf(entry.path);
  const drives = rules.drivesOf(entry.path);
  const drivenBy = rules.drivenByOf(entry.path);
  const pending = overview.pending.get(entry.path);
  const lastChange = overview.lastChange.get(entry.path);
  const { min, max, default: fileDefault } = entry.meta;

  return {
    key: entry.path,
    name: text.name,
    help: text.help,
    kind,
    value: entry.value,
    ...(fileDefault === undefined ? {} : { default: fileDefault }),
    ...(choices.length === 0 ? {} : { choices }),
    ...(kind === 'enum' || min === undefined ? {} : { min }),
    ...(kind === 'enum' || max === undefined ? {} : { max }),
    ...(text.unit === undefined ? {} : { unit: text.unit }),
    ...(text.hint === undefined ? {} : { hint: text.hint }),
    ...(isCautious(entry, described) ? { caution: true } : {}),
    ...(readOnly === undefined ? {} : { readOnly }),
    ...(drives === undefined ? {} : { drives }),
    ...(drivenBy === undefined
      ? {}
      : {
          drivenBy: {
            ...drivenBy,
            name: catalog.entryOf(drivenBy.key)?.name ?? fallbackFor(drivenBy.key).name,
          },
        }),
    ...(described === undefined ? { undescribed: true } : {}),
    ...(pending === undefined ? {} : { pending }),
    ...(lastChange === undefined ? {} : { lastChange }),
  };
}

// Where an option goes: a mod table is always in "Mods", grouped by the table; the rest goes to
// the category of its catalog entry, or to the group of new options of "Mundo e mapa".
function placeOf(entry: LuaEntry, catalog: Catalog) {
  if (entry.table !== undefined && !GAME_TABLES.includes(entry.table)) {
    return { category: 'mods', group: entry.table } as const;
  }
  const described = catalog.entryOf(entry.path);
  if (described === undefined) {
    return { category: NEW_OPTIONS_CATEGORY, group: NEW_OPTIONS_GROUP } as const;
  }
  return { category: described.category, group: undefined } as const;
}

export const MOD_SECTION_MISSING =
  'As opções aparecem depois que o servidor ligar uma vez com este mod.';

// How a group is called: a mod of the catalog has its name, tile and page in the Workshop; a table
// that the catalog does not know yet is shown by the name of the table, with no link.
function groupHeadOf(category: string, table: string, catalog: Catalog) {
  const mod = category === 'mods' ? catalog.modOf(table) : undefined;
  if (mod === undefined) return { name: table };
  return { name: mod.name, abbr: mod.abbr, workshopId: mod.workshopId };
}

// An installed mod of the catalog whose table is not in the file yet: the game writes it only
// after it starts once with the mod. A mod that is not installed any more, with the table still in
// the file, is kept by its options (the file is the truth).
function sectionsMissing(
  named: readonly (readonly [string | undefined, WorldGroup])[],
  catalog: Catalog,
  installed: ReadonlySet<string>,
): WorldGroup[] {
  const present = new Set(named.map(([table]) => table));
  return catalog.mods
    .filter((mod) => installed.has(mod.workshopId) && !present.has(mod.table))
    .map((mod) => ({
      name: mod.name,
      abbr: mod.abbr,
      workshopId: mod.workshopId,
      emptyNote: MOD_SECTION_MISSING,
      settings: [],
    }));
}

// The whole screen as data, from what the file has (the order of the file is kept inside each
// group). Pure: it reads nothing and never keeps anything.
export function buildWorld(
  entries: readonly LuaEntry[],
  catalog: Catalog,
  overview: SandboxOverview,
  rules: WorldRules,
  installed: ReadonlySet<string> = new Set(),
): WorldCategory[] {
  const groups = new Map<string, Map<string | undefined, WorldGroup>>();
  const counts = new Map<string, number>();

  for (const entry of entries) {
    const { category, group } = placeOf(entry, catalog);
    const inCategory = groups.get(category) ?? new Map<string | undefined, WorldGroup>();
    groups.set(category, inCategory);
    const target = inCategory.get(group) ?? {
      ...(group === undefined ? {} : groupHeadOf(category, group, catalog)),
      settings: [],
    };
    inCategory.set(group, target);
    target.settings.push(settingOf(entry, catalog, overview, rules));
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }

  return CATEGORIES.map(({ id, name, note }) => {
    const found = groups.get(id);
    // The unnamed group of a category that is not "Mods" is always there, even when empty.
    const unnamed = found?.get(undefined) ?? { settings: [] };
    const named = [...(found?.entries() ?? [])].filter(([group]) => group !== undefined);
    const list = [
      ...(id === 'mods' ? [] : [unnamed]),
      ...named.map(([, group]) => group),
      ...(id === 'mods' ? sectionsMissing(named, catalog, installed) : []),
    ];
    return {
      id,
      name,
      count: counts.get(id) ?? 0,
      ...(note === undefined ? {} : { note }),
      groups: list,
    };
  });
}
