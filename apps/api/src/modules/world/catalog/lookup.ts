import { COMMON_LISTS } from './lists';
import { ENTRIES_BY_CATEGORY } from './entries';
import { MOD_TABLES, type ModTable } from './mod-tables';
import { type CatalogEntry } from './types';

export const FALLBACK_HELP = 'Sem descrição em português ainda.';

// The text for an option of the file that the catalog does not describe: the key as the name.
// The screen marks it `undescribed`.
export function fallbackFor(key: string): { name: string; help: string } {
  return { name: key, help: FALLBACK_HELP };
}

export interface Catalog {
  entries: readonly CatalogEntry[];
  entryOf(key: string): CatalogEntry | undefined;
  mods: readonly ModTable[];
  // The mod that owns a table of the file; undefined for a table the catalog does not know yet.
  modOf(table: string): ModTable | undefined;
}

export function createCatalog(
  entries: readonly CatalogEntry[],
  mods: readonly ModTable[] = [],
): Catalog {
  const byKey = new Map<string, CatalogEntry>();
  for (const entry of entries) if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  // Two items of the Workshop on the same table make one group: the first one stays.
  const byTable = new Map<string, ModTable>();
  for (const mod of mods) if (!byTable.has(mod.table)) byTable.set(mod.table, mod);
  return {
    entries,
    entryOf: (key) => byKey.get(key),
    mods: [...byTable.values()],
    modOf: (table) => byTable.get(table),
  };
}

export const catalog: Catalog = createCatalog(
  Object.values(ENTRIES_BY_CATEGORY).flat(),
  MOD_TABLES,
);

export const catalogEntryOf = (key: string): CatalogEntry | undefined => catalog.entryOf(key);

// The text of each value of the list of an entry: its own labels or the common list it picked.
export function labelsOf(entry: CatalogEntry): Readonly<Record<number, string>> | undefined {
  if (entry.labels !== undefined) return entry.labels;
  return entry.list === undefined ? undefined : COMMON_LISTS[entry.list];
}
