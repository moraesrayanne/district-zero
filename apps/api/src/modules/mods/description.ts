import { ModId, MapFolder, WorkshopId } from '@dz/shared';

// The convention of the community of Project Zomboid: the page lists "Mod ID: <id>" (one line per
// mod), "Map Folder: <folder>" and sometimes "Workshop ID: <n>". It is not a rule of the Steam, so
// it is read here and not in the adapter. Nothing is ever made up from the title.

export interface ReadDescription {
  modIds: string[];
  mapFolders: string[];
  // The Workshop IDs the text quotes (the items it says it needs, for instance).
  workshopIds: string[];
}

// [b], [/h1], [url=...], [*]: the marks go, the text between them stays.
const BBCODE_TAG = /\[\/?(?:[A-Za-z][A-Za-z0-9]*|\*)(?:[= ][^\]\n]*)?\]/g;

export function stripBbcode(text: string): string {
  return text.replaceAll(BBCODE_TAG, '');
}

// "Mod ID:", "Mod ID :", "ModID:", "mod id:" and the same for the other two labels.
const MOD_ID_LINE = /^\s*mod\s*id\s*:\s*(.+?)\s*$/i;
const MAP_FOLDER_LINE = /^\s*map\s*folder\s*:\s*(.+?)\s*$/i;
const WORKSHOP_ID_LINE = /^\s*workshop\s*id\s*:\s*(.+?)\s*$/i;

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

// A value that the game file cannot hold (`;`, `=`, control characters) is dropped instead of
// being fixed: a wrong Mod ID is worse than none, and the person can type it.
function accepted(values: string[], schema: typeof ModId): string[] {
  return unique(values.flatMap((value) => value.split(';')))
    .map((value) => value.trim())
    .filter((value) => schema.safeParse(value).success);
}

export function readDescription(raw: string): ReadDescription {
  const lines = stripBbcode(raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n')).split('\n');
  const modIds: string[] = [];
  const mapFolders: string[] = [];
  const workshopIds: string[] = [];

  for (const line of lines) {
    const mod = MOD_ID_LINE.exec(line)?.[1];
    if (mod !== undefined) {
      modIds.push(mod);
      continue;
    }
    const map = MAP_FOLDER_LINE.exec(line)?.[1];
    if (map !== undefined) {
      mapFolders.push(map);
      continue;
    }
    const workshop = WORKSHOP_ID_LINE.exec(line)?.[1];
    if (workshop !== undefined) workshopIds.push(workshop);
  }

  return {
    modIds: accepted(modIds, ModId),
    mapFolders: accepted(mapFolders, MapFolder),
    workshopIds: unique(workshopIds.map((value) => value.trim())).filter(
      (value) => WorkshopId.safeParse(value).success,
    ),
  };
}
