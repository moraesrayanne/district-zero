import { lookup, parseKeyValues, type KeyValues } from '../app-manifest/key-values';

// When the author published the version of each mod that is installed, by Workshop ID.
export type InstalledVersions = ReadonlyMap<string, Date>;

function section(block: KeyValues, name: string): KeyValues | undefined {
  const value = lookup(block, name);
  return typeof value === 'object' ? value : undefined;
}

// The text of an appworkshop_<app>.acf to the `timeupdated` of each installed item. It reads one key
// of each item and nothing else: whatever else the file carries about people or paths is never
// taken. An item with no valid date is left out (no date, no notice). null when the text is cut or
// is not the file of the Workshop: "I do not know", never an error.
export function parseWorkshopRegistry(source: string): InstalledVersions | null {
  let root: KeyValues;
  try {
    root = parseKeyValues(source);
  } catch {
    return null;
  }

  const installed = section(section(root, 'AppWorkshop') ?? {}, 'WorkshopItemsInstalled');
  if (!installed) return null;

  const versions = new Map<string, Date>();
  for (const [id, item] of Object.entries(installed)) {
    if (!/^\d+$/.test(id) || typeof item !== 'object') continue;
    const updated = lookup(item, 'timeupdated');
    if (typeof updated !== 'string' || !/^\d+$/.test(updated)) continue;
    const at = new Date(Number(updated) * 1000);
    if (Number.isNaN(at.getTime())) continue;
    versions.set(id, at);
  }
  return versions;
}
