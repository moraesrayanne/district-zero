import {
  type InstalledMod,
  type InstalledModsResponse,
  type ModInstallIntent,
  type ModWarning,
  type WorkshopItemDetails,
  type WorkshopSearchQuery,
  type WorkshopSearchResult,
} from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { IniError, readModLines, type ModLines } from '../../core/ini';
import { type Clock } from '../../platform/clock';
import { readDescription } from './description';
import { readModInfo, type ModInfo } from './mod-info';
import {
  unknownLoadResults,
  type ModChanges,
  type ModLoadResults,
  type ServerIni,
  type SteamWorkshop,
  type WorkshopFiles,
  type WorkshopModFolder,
} from './ports';

export const SEARCH_TTL_MS = 60_000;
export const DETAILS_TTL_MS = 10 * 60_000;
export const MAX_CACHE_ENTRIES = 200;
// How many items ask the Steam at the same time when the list is built.
const STEAM_CONCURRENCY = 4;

// Keeps the answer for a while so the same window does not ask the Steam twice, and the daily quota
// of the key lasts. Only answers are kept: an error is tried again at the next request.
function createCache<T>(clock: Clock, ttlMs: number, maxEntries: number) {
  const entries = new Map<string, { value: T; expiresAt: number }>();
  return {
    get(key: string): T | undefined {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= clock.now().getTime()) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key: string, value: T) {
      entries.delete(key);
      entries.set(key, { value, expiresAt: clock.now().getTime() + ttlMs });
      // The oldest entry goes first: a Map keeps the order of insertion.
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
  };
}

export interface ModsService {
  search(query: WorkshopSearchQuery): Promise<WorkshopSearchResult>;
  details(workshopId: string): Promise<WorkshopItemDetails>;
  // INSTALLED_MODS_UNAVAILABLE when the district.ini cannot be read: never an empty list, which
  // would look like "no mod installed". The Steam failing never fails the list.
  listInstalled(): Promise<InstalledModsResponse>;
}

export interface ModsServiceDeps {
  steam: SteamWorkshop;
  clock: Clock;
  ini: ServerIni;
  workshopFiles: WorkshopFiles;
  changes: ModChanges;
  loadResults?: ModLoadResults;
  // Per kind of answer; the oldest goes first.
  maxEntries?: number;
}

function unavailable(reason: string): AppError {
  return new AppError('INSTALLED_MODS_UNAVAILABLE', 'The mods of the server cannot be listed now', {
    details: { reason },
  });
}

// The three lines of the file, and nothing else: the rest of the file (passwords included) is
// never looked at, kept or logged.
async function readLines(ini: ServerIni): Promise<ModLines> {
  try {
    return readModLines(await ini.read());
  } catch (error) {
    if (error instanceof IniError) throw unavailable(error.code);
    if (error instanceof AppError && error.code === 'INI_UNREADABLE') throw unavailable(error.code);
    throw error;
  }
}

interface Offered {
  folder: string;
  info: ModInfo | null;
}

function offeredBy(folders: readonly WorkshopModFolder[]): Offered[] {
  return folders.map(({ folder, modInfo }) => {
    if (modInfo === null) return { folder, info: null };
    try {
      return { folder, info: readModInfo(modInfo) };
    } catch {
      // Too large to be a mod.info: as if the mod had none.
      return { folder, info: null };
    }
  });
}

const unique = (items: readonly string[]) => [...new Set(items)];

export function createModsService({
  steam,
  clock,
  ini,
  workshopFiles,
  changes,
  loadResults = unknownLoadResults,
  maxEntries = MAX_CACHE_ENTRIES,
}: ModsServiceDeps): ModsService {
  const searches = createCache<WorkshopSearchResult>(clock, SEARCH_TTL_MS, maxEntries);
  const detailsCache = createCache<WorkshopItemDetails>(clock, DETAILS_TTL_MS, maxEntries);

  async function details(workshopId: string): Promise<WorkshopItemDetails> {
    const cached = detailsCache.get(workshopId);
    if (cached) return cached;

    const { description, ...item } = await steam.details(workshopId);
    const { modIds, mapFolders } = readDescription(description);
    const result = { ...item, modIds, mapFolders };
    detailsCache.set(workshopId, result);
    return result;
  }

  // The title, the image and the Mod IDs of the page, for the items the Steam knows. An item it
  // does not know is left out; when it stops answering the rest is not even asked.
  async function fromSteam(workshopIds: readonly string[]) {
    const found = new Map<string, WorkshopItemDetails>();
    let down = false;
    let next = 0;
    async function worker() {
      while (!down) {
        const workshopId = workshopIds[next++];
        if (workshopId === undefined) return;
        try {
          found.set(workshopId, await details(workshopId));
        } catch (error) {
          if (!(error instanceof AppError && error.code === 'WORKSHOP_ITEM_NOT_FOUND')) down = true;
        }
      }
    }
    const workers = Math.min(STEAM_CONCURRENCY, workshopIds.length);
    await Promise.all(Array.from({ length: workers }, worker));
    return found;
  }

  return {
    async search(query) {
      const key = JSON.stringify([query.q, query.sort, query.page, query.perPage]);
      const cached = searches.get(key);
      if (cached) return cached;

      const result = await steam.search(query);
      searches.set(key, result);
      return result;
    },

    details,

    async listInstalled() {
      const lines = await readLines(ini);
      const pending = await changes.pending();
      const pendingInstalls = new Map<string, ModInstallIntent>();
      const removing = new Set<string>();
      for (const intent of pending) {
        if (intent.type === 'mod.install') pendingInstalls.set(intent.workshopId, intent);
        else removing.add(intent.workshopId);
      }

      const inFile = unique(lines.workshopItems);
      const waiting = [...pendingInstalls.keys()].filter((id) => !inFile.includes(id));
      const installs = await changes.installsOf(inFile);
      const steamInfo = await fromSteam([...inFile, ...waiting]);
      const willBeActive = new Set(
        [...pendingInstalls.values()].flatMap((intent) => intent.modIds),
      );

      const active = new Set(lines.mods);
      const claimed = new Set<string>();
      const warnings: ModWarning[] = [];
      const items: InstalledMod[] = [];

      for (const workshopId of [...inFile, ...waiting]) {
        const listed = inFile.includes(workshopId);
        const intent = pendingInstalls.get(workshopId) ?? installs.get(workshopId);
        const info = steamInfo.get(workshopId);
        const files = listed ? await workshopFiles.readItem(workshopId) : null;
        const offered = offeredBy(files?.mods ?? []);
        const offeredIds = unique(
          offered.flatMap(({ info: modInfo }) => (modInfo?.id ? [modInfo.id] : [])),
        );

        // What the item brings: the mod.info when there is one, otherwise what the person chose
        // when installing, otherwise what the page of the Steam says.
        const candidates =
          offeredIds.length > 0 ? offeredIds : unique(intent?.modIds ?? info?.modIds ?? []);
        const mine: string[] = [];
        for (const modId of candidates) {
          if (claimed.has(modId)) {
            warnings.push({ code: 'duplicated_mod_id', workshopId, modId });
            continue;
          }
          mine.push(modId);
        }
        // Chosen when installing, active, and not in the mod.info: the id changed (MOD-05).
        const strays =
          offeredIds.length > 0
            ? unique(intent?.modIds ?? []).filter(
                (modId) => active.has(modId) && !offeredIds.includes(modId) && !claimed.has(modId),
              )
            : [];
        for (const modId of strays)
          warnings.push({ code: 'mod_id_not_in_item', workshopId, modId });

        const own = [...mine, ...strays];
        const activeIds = listed ? lines.mods.filter((modId) => own.includes(modId)) : own;
        if (listed) for (const modId of activeIds) claimed.add(modId);

        const maps =
          listed && files
            ? unique(files.mods.flatMap((folder) => folder.maps)).sort()
            : unique(intent?.maps ?? info?.mapFolders ?? []);
        const requires = unique(
          files
            ? offered.flatMap(({ info: modInfo }) =>
                modInfo?.id && activeIds.includes(modInfo.id) ? modInfo.require : [],
              )
            : (intent?.requires ?? []),
        ).filter((modId) => !own.includes(modId));
        const missingRequires = requires.filter(
          (modId) => !active.has(modId) && !willBeActive.has(modId),
        );
        for (const modId of missingRequires) {
          warnings.push({ code: 'missing_dependency', workshopId, modId });
        }

        const name = offered.find(({ info: modInfo }) => modInfo?.name)?.info?.name;
        items.push({
          workshopId,
          title: info?.title ?? intent?.title ?? name ?? workshopId,
          previewUrl: info?.previewUrl ?? null,
          modIds: activeIds,
          availableModIds: listed ? own.filter((modId) => !active.has(modId)) : [],
          maps,
          mapInUse: maps.filter((map) => lines.map.includes(map)),
          requires,
          missingRequires,
          status:
            files === null
              ? 'pending_download'
              : loadResults.statusOf({ workshopId, modIds: activeIds }),
          pending: removing.has(workshopId) ? 'remove' : listed ? null : 'install',
        });
      }

      return {
        items,
        withoutItem: unique(lines.mods.filter((modId) => !claimed.has(modId))),
        warnings,
      };
    },
  };
}
