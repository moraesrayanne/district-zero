import {
  MAX_DESCRIPTION_LENGTH,
  ModId,
  type Author,
  type InstallCheckResponse,
  type InstallModRequest,
  type InstallModResponse,
  type InstalledMod,
  type ModRemoveIntent,
  type RemovalBlock,
  type RemovalCheckResponse,
  type RemoveModResponse,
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
import { noInstalledVersions, type InstalledVersionSource } from './workshop-registry';
import { type Logger } from '../../platform/logger';
import {
  unknownLoadResults,
  type ModActivity,
  type ModBackup,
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
  // The same steps 1 to 3 of installMod, creating nothing.
  checkInstall(workshopId: string, actorId: number): Promise<InstallCheckResponse>;
  // MOD_ALREADY_INSTALLED, MISSING_DEPENDENCIES, WORKSHOP_ITEM_NOT_FOUND and STEAM_UNAVAILABLE stop
  // it; what the changes refuse (conflict, operation running, backup) goes through unchanged.
  installMod(input: {
    actor: Author;
    ip?: string;
    request: ParsedInstallRequest;
  }): Promise<InstallModResponse>;
  // What the window of the removal tells before asking for the password; creates nothing.
  // MOD_HAS_PENDING_CHANGE and MOD_NOT_INSTALLED stop it.
  checkRemoval(workshopId: string): Promise<RemovalCheckResponse>;
  // The same check again, then MOD_PROVIDES_MAP_IN_USE or NO_RECENT_BACKUP stop it; otherwise the
  // removal goes to the changes (written now with the server off, pending otherwise). The password
  // was confirmed by the route.
  removeMod(input: {
    actor: Extract<Author, { kind: 'user' }>;
    ip?: string;
    workshopId: string;
  }): Promise<RemoveModResponse>;
}

export interface ModsServiceDeps {
  steam: SteamWorkshop;
  clock: Clock;
  ini: ServerIni;
  workshopFiles: WorkshopFiles;
  changes: ModChanges;
  backup: ModBackup;
  activity: ModActivity;
  logger?: Pick<Logger, 'error'>;
  loadResults?: ModLoadResults;
  // The version of each mod the SteamCMD has installed; nothing known when left out.
  installedVersions?: InstalledVersionSource;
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

// The Steam says when the author last changed the item; the registry of the SteamCMD says when the
// author published the version that is installed (not when it was downloaded). A later date on the
// Steam means a newer version, downloaded at the next start. Either side missing: not known.
//
// Known limit: the author who only edits the text of the page may also move the date of the Steam,
// with nothing new to download, and the notice would show. Whether it goes away at the next start
// is not confirmed (spike #281). Comparing `hcontent_file` of the Steam with the manifest of the
// registry may tell the two cases apart; not checked.
function updateAvailable(steam: string | undefined, installed: Date | undefined): boolean | null {
  if (steam === undefined || installed === undefined) return null;
  const published = Date.parse(steam);
  if (Number.isNaN(published)) return null;
  return published > installed.getTime();
}

const unique = (items: readonly string[]) => [...new Set(items)];

const MAX_TITLE = 200;
const MAX_REQUIRES = 100;
const MAX_INTENT_ITEMS = 100;
// What the Atividade keeps of the items that depended on the removed mod (it has 4 KB).
const ACTIVITY_DEPENDENTS = 5;
const ACTIVITY_TITLE = 60;

export type ParsedInstallRequest = Omit<InstallModRequest, 'acknowledgeMissingDependencies'> & {
  acknowledgeMissingDependencies: boolean;
};

function uniqueAuthors(authors: readonly Author[]): Author[] {
  const seen = new Set<string>();
  return authors.filter((author) => {
    const key = author.kind === 'user' ? `u${author.id}` : 'system';
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function createModsService({
  steam,
  clock,
  ini,
  workshopFiles,
  changes,
  backup,
  activity,
  logger,
  loadResults = unknownLoadResults,
  installedVersions = noInstalledVersions,
  maxEntries = MAX_CACHE_ENTRIES,
}: ModsServiceDeps): ModsService {
  const searches = createCache<WorkshopSearchResult>(clock, SEARCH_TTL_MS, maxEntries);
  const detailsCache = createCache<WorkshopItemDetails>(clock, DETAILS_TTL_MS, maxEntries);

  async function details(workshopId: string): Promise<WorkshopItemDetails> {
    const cached = detailsCache.get(workshopId);
    if (cached) return cached;

    const { description, ...item } = await steam.details(workshopId);
    const { modIds, mapFolders } = readDescription(description);
    const result = {
      ...item,
      description: description.slice(0, MAX_DESCRIPTION_LENGTH),
      modIds,
      mapFolders,
    };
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

  // `withSteam` false leaves out the title and the image: what the install needs does not.
  async function buildInstalled(withSteam: boolean): Promise<InstalledModsResponse> {
    const lines = await readLines(ini);
    const pending = (await changes.pending()).map((change) => change.intent);
    const pendingInstalls = new Map<string, ModInstallIntent>();
    const removing = new Set<string>();
    for (const intent of pending) {
      if (intent.type === 'mod.install') pendingInstalls.set(intent.workshopId, intent);
      else if (intent.type === 'mod.remove') removing.add(intent.workshopId);
    }

    const inFile = unique(lines.workshopItems);
    const waiting = [...pendingInstalls.keys()].filter((id) => !inFile.includes(id));
    const installs = await changes.installsOf(inFile);
    const steamInfo = withSteam
      ? await fromSteam([...inFile, ...waiting])
      : new Map<string, WorkshopItemDetails>();
    const installedAt = withSteam ? await installedVersions.read() : null;
    const willBeActive = new Set([...pendingInstalls.values()].flatMap((intent) => intent.modIds));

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
      for (const modId of strays) warnings.push({ code: 'mod_id_not_in_item', workshopId, modId });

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
        updateAvailable: listed
          ? updateAvailable(info?.updatedAt, installedAt?.get(workshopId))
          : null,
      });
    }

    return {
      items,
      withoutItem: unique(lines.mods.filter((modId) => !claimed.has(modId))),
      warnings,
    };
  }

  // Steps 1 to 3 of the install: the item must exist, then what is installed or waiting, then what
  // the item needs that is not there. `state` is the entry of the list when it is already there.
  async function prepareInstall(workshopId: string) {
    const item = await details(workshopId);
    const installed = (await buildInstalled(false)).items;
    const state = installed.find((entry) => entry.workshopId === workshopId) ?? null;
    const known = new Set(installed.map((entry) => entry.workshopId));
    const missing = item.requiredItems.filter((required) => !known.has(required.workshopId));
    return { item, state, missing, installed };
  }

  // The Mod IDs that must load before the new one: those of each required item, from the list when
  // it is there, from the page of the Steam when it is not (a miss is only a missing warning).
  async function requiredModIds(
    required: readonly { workshopId: string }[],
    installed: readonly InstalledMod[],
  ): Promise<string[]> {
    const found: string[] = [];
    for (const { workshopId } of required) {
      const entry = installed.find((item) => item.workshopId === workshopId);
      if (entry) {
        found.push(...(entry.modIds.length > 0 ? entry.modIds : entry.availableModIds));
        continue;
      }
      try {
        found.push(...(await details(workshopId)).modIds);
      } catch {
        // The Steam does not know it: the screen already lists it as missing.
      }
    }
    return unique(found)
      .filter((modId) => ModId.safeParse(modId).success)
      .slice(0, MAX_REQUIRES);
  }

  interface RemovalPlan {
    item: InstalledMod;
    // What leaves Mods=: the item's active Mod IDs that no other item offers.
    modIds: string[];
    maps: string[];
    blocked: RemovalBlock | null;
    dependents: { workshopId: string; title: string }[];
  }

  // The folders of maps of the item: the disk, else what the install recorded, else the page of
  // the Steam; null when none of them can say.
  async function mapsOf(workshopId: string): Promise<string[] | null> {
    try {
      const files = await workshopFiles.readItem(workshopId);
      if (files) return unique(files.mods.flatMap((folder) => folder.maps)).sort();
    } catch {
      // Not readable: the other sources still may say.
    }
    const intent = (await changes.installsOf([workshopId])).get(workshopId);
    if (intent) return intent.maps;
    try {
      return (await details(workshopId)).mapFolders;
    } catch {
      return null;
    }
  }

  async function planRemoval(workshopId: string): Promise<RemovalPlan> {
    const waiting = (await changes.pending()).find(
      (change) => change.intent.type !== 'sandbox.set' && change.intent.workshopId === workshopId,
    );
    if (waiting) {
      throw new AppError('MOD_HAS_PENDING_CHANGE', 'The mod already has a change waiting', {
        details: { changeId: waiting.id, type: waiting.intent.type },
      });
    }

    const installed = await buildInstalled(true);
    const item = installed.items.find((entry) => entry.workshopId === workshopId);
    if (!item) throw new AppError('MOD_NOT_INSTALLED', 'The mod is not installed');

    const inUse = (await readLines(ini)).map;
    const maps = await mapsOf(workshopId);
    let blocked: RemovalBlock | null = null;
    if (maps === null) blocked = { reason: 'map_unknown' };
    else if (maps.some((map) => inUse.includes(map))) {
      blocked = { reason: 'map_in_use', maps: maps.filter((map) => inUse.includes(map)) };
    }

    // A Mod ID that a later item also offers stays: the other still needs it.
    const shared = new Set(
      installed.warnings
        .filter(
          (warning) => warning.code === 'duplicated_mod_id' && warning.workshopId !== workshopId,
        )
        .map((warning) => warning.modId),
    );
    const modIds = item.modIds.filter((modId) => !shared.has(modId));

    const mine = new Set([...item.modIds, ...item.availableModIds]);
    const others = installed.items.filter((entry) => entry.workshopId !== workshopId);
    const steamInfo = await fromSteam(others.map((entry) => entry.workshopId));
    const dependents = others
      .filter(
        (entry) =>
          entry.requires.some((modId) => mine.has(modId)) ||
          steamInfo
            .get(entry.workshopId)
            ?.requiredItems.some((required) => required.workshopId === workshopId) === true,
      )
      .map((entry) => ({ workshopId: entry.workshopId, title: entry.title }));

    return { item, modIds, maps: maps ?? [], blocked, dependents };
  }

  async function removalCheck(workshopId: string) {
    const plan = await planRemoval(workshopId);
    const recent = await backup.hasRecentBackup();
    return { plan, recent };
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

    listInstalled: () => buildInstalled(true),

    async checkInstall(workshopId, actorId) {
      const { missing, state } = await prepareInstall(workshopId);
      const others = (await changes.pending()).flatMap((change) =>
        change.author.kind === 'user' && change.author.id !== actorId ? [change.author] : [],
      );
      return {
        alreadyInstalled: state !== null,
        missingDependencies: missing,
        outcome: changes.serverIsOff() ? 'apply_now' : 'pending',
        otherUsersPending: uniqueAuthors(others),
      };
    },

    async checkRemoval(workshopId) {
      const { plan, recent } = await removalCheck(workshopId);
      return {
        workshopId,
        title: plan.item.title,
        modIds: plan.modIds,
        blocked: plan.blocked,
        dependents: plan.dependents,
        backup: {
          recent: recent.recent,
          lastSuccessAt: recent.lastSuccessAt?.toISOString() ?? null,
        },
        outcome: changes.serverIsOff() ? 'apply_now' : 'pending',
      };
    },

    async removeMod({ actor, ip, workshopId }) {
      const { plan, recent } = await removalCheck(workshopId);
      if (plan.blocked) {
        throw new AppError('MOD_PROVIDES_MAP_IN_USE', 'The mod provides a map that is in use', {
          details: {
            reason: plan.blocked.reason,
            maps: plan.blocked.reason === 'map_in_use' ? plan.blocked.maps : [],
          },
        });
      }
      if (!recent.recent) {
        throw new AppError('NO_RECENT_BACKUP', 'There is no recent backup with success', {
          details: { lastBackupAt: recent.lastSuccessAt?.toISOString() ?? null },
        });
      }

      const title = plan.item.title.trim().slice(0, MAX_TITLE) || workshopId;
      const intent: ModRemoveIntent = {
        type: 'mod.remove',
        workshopId,
        title,
        modIds: plan.modIds.slice(0, MAX_INTENT_ITEMS),
        maps: plan.maps.slice(0, MAX_INTENT_ITEMS),
      };
      const result = await changes.submit(intent, actor, ip, {});

      try {
        await activity.record({
          actor: actor.id,
          action: 'mod.remove',
          ...(ip === undefined ? {} : { ip }),
          details: {
            workshopId,
            title: title.slice(0, ACTIVITY_TITLE),
            result: result.result,
            dependents: plan.dependents.slice(0, ACTIVITY_DEPENDENTS).map((dependent) => ({
              workshopId: dependent.workshopId,
              title: dependent.title.slice(0, ACTIVITY_TITLE),
            })),
            ...(result.copyCreatedAt ? { copyCreatedAt: result.copyCreatedAt } : {}),
          },
        });
      } catch (error) {
        // The removal was made; a line of the Atividade that could not be written is not worth an error.
        logger?.error({ err: error }, 'could not record the removal of a mod');
      }
      return { ...result, dependents: plan.dependents };
    },

    async installMod({ actor, ip, request }) {
      const { item, missing, state, installed } = await prepareInstall(request.workshopId);
      if (state !== null) {
        throw new AppError('MOD_ALREADY_INSTALLED', 'The mod is already installed or waiting', {
          details: {
            pendingRemoval: state.pending === 'remove',
            pendingInstall: state.pending === 'install',
          },
        });
      }
      if (missing.length > 0 && !request.acknowledgeMissingDependencies) {
        throw new AppError('MISSING_DEPENDENCIES', 'Items this mod needs are not installed', {
          details: { items: missing },
        });
      }

      const intent: ModInstallIntent = {
        type: 'mod.install',
        workshopId: request.workshopId,
        title: item.title.trim().slice(0, MAX_TITLE) || request.workshopId,
        modIds: request.modIds,
        maps: request.mapFolders,
        requires: await requiredModIds(item.requiredItems, installed),
      };
      const result = await changes.submit(intent, actor, ip, { replace: request.replace });
      return { ...result, missingDependencies: missing };
    },
  };
}
