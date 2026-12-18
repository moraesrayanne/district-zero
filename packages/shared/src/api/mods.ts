import { z } from 'zod';
import { Author } from '../domain/author';
import { MapFolder, ModId, WorkshopId } from '../domain/changes';
import { withPasswordConfirmation } from './account';
import { SubmitResult } from './changes';

// The Workshop of the game as the panel sees it. Nothing here is the JSON of the Steam: the API
// reads it and answers in this smaller shape (the Workshop IDs stay text: they pass the safe
// integer of JavaScript).

export const WORKSHOP_SORTS = [
  'relevance',
  'popular',
  'subscriptions',
  'recent',
  'updated',
] as const;
export const WorkshopSort = z.enum(WORKSHOP_SORTS);
export type WorkshopSort = z.infer<typeof WorkshopSort>;

export const MAX_SEARCH_TEXT = 100;
export const MAX_PER_PAGE = 100;

// GET /api/mods/workshop. An empty text lists by the chosen order.
export const WorkshopSearchQuery = z.strictObject({
  q: z.string().trim().max(MAX_SEARCH_TEXT).default(''),
  sort: WorkshopSort.default('relevance'),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(MAX_PER_PAGE).default(20),
});
export type WorkshopSearchQuery = z.output<typeof WorkshopSearchQuery>;

export const WorkshopItemSummary = z.strictObject({
  workshopId: WorkshopId,
  title: z.string(),
  // Only an https image from a host the page allows (CSP); null shows the reserved space.
  previewUrl: z.string().nullable(),
  shortDescription: z.string(),
  subscriptions: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  tags: z.array(z.string()),
});
export type WorkshopItemSummary = z.infer<typeof WorkshopItemSummary>;

export const WorkshopSearchResult = z.strictObject({
  items: z.array(WorkshopItemSummary),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  perPage: z.number().int().positive(),
});
export type WorkshopSearchResult = z.infer<typeof WorkshopSearchResult>;

// A mod that this one needs. `title` is null when the item is gone from the Workshop.
export const RequiredItem = z.strictObject({
  workshopId: WorkshopId,
  title: z.string().nullable(),
});
export type RequiredItem = z.infer<typeof RequiredItem>;

// GET /api/mods/workshop/:workshopId. The Mod IDs and the map folders come from the description of
// the page (the mod.info only exists after the download); an empty list means the person types them.
export const MAX_DESCRIPTION_LENGTH = 20_000;

export const WorkshopItemDetails = WorkshopItemSummary.extend({
  // The whole text of the page, BBCode included: the screen turns it into plain text (never HTML).
  // Cut at MAX_DESCRIPTION_LENGTH so one huge page cannot weigh on the answer.
  description: z.string().max(MAX_DESCRIPTION_LENGTH),
  modIds: z.array(z.string()),
  mapFolders: z.array(z.string()),
  requiredItems: z.array(RequiredItem),
  // The item is of Project Zomboid. Another game's item is refused, so this is always true.
  appMatches: z.boolean(),
});
export type WorkshopItemDetails = z.infer<typeof WorkshopItemDetails>;

export const WorkshopParams = z.strictObject({ workshopId: WorkshopId });

// The `details` of WORKSHOP_ITEM_NOT_FOUND, so the screen can say why.
export const WORKSHOP_NOT_FOUND_REASONS = ['collection', 'other_app', 'unavailable'] as const;
export const WorkshopNotFoundDetails = z.strictObject({
  reason: z.enum(WORKSHOP_NOT_FOUND_REASONS),
});
export type WorkshopNotFoundDetails = z.infer<typeof WorkshopNotFoundDetails>;

// GET /api/mods: what the server loads, from the district.ini (Mods=, WorkshopItems=, Map=), the
// folder of the Workshop and the mod.info of each mod.

// `pending_download`: the item is in the file but not on the disk yet ("Será baixado ao ligar").
// `loaded` and `not_loaded` come from what the last start said about it; `unchecked` is "not known".
export const MOD_STATUSES = ['pending_download', 'loaded', 'not_loaded', 'unchecked'] as const;
export const ModStatus = z.enum(MOD_STATUSES);
export type ModStatus = z.infer<typeof ModStatus>;

export const InstalledMod = z.strictObject({
  workshopId: WorkshopId,
  // The title of the Workshop; the name of the mod.info when the Steam does not answer.
  title: z.string(),
  // Only an https image from a host the page allows (CSP); null shows the reserved space.
  previewUrl: z.string().nullable(),
  // The Mod IDs of the item that are in Mods=, in the order of the line.
  modIds: z.array(z.string()),
  // What the item offers (mod.info) and is not active.
  availableModIds: z.array(z.string()),
  // The folders of the maps of the item, and which of them are in Map=.
  maps: z.array(z.string()),
  mapInUse: z.array(z.string()),
  // The Mod IDs the active mods of the item ask for (require=), and those that are not active.
  requires: z.array(z.string()),
  missingRequires: z.array(z.string()),
  status: ModStatus,
  // A change that waits for the next start: an install that is not in the file yet, or a removal.
  pending: z.enum(['install', 'remove']).nullable(),
  // true: the author published a version after the one installed, and the next start downloads it.
  // false: up to date. null: not known (the Steam does not answer, the registry of the SteamCMD is
  // not readable or has no entry for the item).
  updateAvailable: z.boolean().nullable(),
});
export type InstalledMod = z.infer<typeof InstalledMod>;

export const MOD_WARNING_CODES = [
  'missing_dependency',
  'mod_id_not_in_item',
  'duplicated_mod_id',
] as const;
export const ModWarningCode = z.enum(MOD_WARNING_CODES);
export type ModWarningCode = z.infer<typeof ModWarningCode>;

export const ModWarning = z.strictObject({
  code: ModWarningCode,
  workshopId: WorkshopId,
  modId: z.string(),
});
export type ModWarning = z.infer<typeof ModWarning>;

export const InstalledModsResponse = z.strictObject({
  // In the order of WorkshopItems=, then the installs that are still pending.
  items: z.array(InstalledMod),
  // The Mod IDs of Mods= that no item of the Workshop offers (edited by hand): shown, never removed.
  withoutItem: z.array(z.string()),
  warnings: z.array(ModWarning),
});
export type InstalledModsResponse = z.infer<typeof InstalledModsResponse>;

// Installing: POST /api/mods

export const MAX_INSTALL_MOD_IDS = 20;
export const MAX_INSTALL_MAP_FOLDERS = 10;
const MAX_ITEM_LENGTH = 100;

// The same rule as the file (domain/changes), shorter, and a `,` is not accepted in a Mod ID: it is
// the separator of `require=`. A map folder may have one ("Muldraugh, KY").
const InstallModId = ModId.max(MAX_ITEM_LENGTH).refine(
  (value) => !value.includes(','),
  'contains a comma',
);
const InstallMapFolder = MapFolder.max(MAX_ITEM_LENGTH);

const noRepeats = (items: readonly string[]) => new Set(items).size === items.length;

export const InstallModRequest = z.strictObject({
  workshopId: WorkshopId,
  // What the person confirmed, in the order they want in Mods=.
  modIds: z
    .array(InstallModId)
    .min(1)
    .max(MAX_INSTALL_MOD_IDS)
    .refine(noRepeats, 'repeated Mod ID'),
  mapFolders: z
    .array(InstallMapFolder)
    .max(MAX_INSTALL_MAP_FOLDERS)
    .refine(noRepeats, 'repeated map folder'),
  // The person saw that required items are missing and wants to install anyway.
  acknowledgeMissingDependencies: z.boolean().default(false),
  // Takes the place of the pending change of another person on the same item.
  replace: z.boolean().optional(),
});
export type InstallModRequest = z.input<typeof InstallModRequest>;

// `result` says whether it was written now or waits; the required items that are not installed
// come back too, so the screen can list them.
export const InstallModResponse = SubmitResult.extend({
  missingDependencies: z.array(RequiredItem),
});
export type InstallModResponse = z.infer<typeof InstallModResponse>;

// GET /api/mods/workshop/:workshopId/install-check: what the window of installation tells before
// asking for the confirmation. Creates nothing.
export const INSTALL_OUTCOMES = ['apply_now', 'pending'] as const;
export const InstallCheckResponse = z.strictObject({
  // In the file or with an install that waits: POST would answer MOD_ALREADY_INSTALLED.
  alreadyInstalled: z.boolean(),
  missingDependencies: z.array(RequiredItem),
  // `apply_now`: the server is off and the file is written in the same request.
  outcome: z.enum(INSTALL_OUTCOMES),
  // The people, other than you, who have changes waiting: they go with this one at the next start.
  otherUsersPending: z.array(Author),
});
export type InstallCheckResponse = z.infer<typeof InstallCheckResponse>;

// The `details` of MOD_ALREADY_INSTALLED and MISSING_DEPENDENCIES.
export const ModAlreadyInstalledDetails = z.strictObject({
  // A removal of the item waits: discarding it is how the intent is undone.
  pendingRemoval: z.boolean(),
  pendingInstall: z.boolean(),
});
export type ModAlreadyInstalledDetails = z.infer<typeof ModAlreadyInstalledDetails>;
export const MissingDependenciesDetails = z.strictObject({ items: z.array(RequiredItem) });
export type MissingDependenciesDetails = z.infer<typeof MissingDependenciesDetails>;

// Removing: GET /api/mods/:workshopId/removal-check and POST /api/mods/:workshopId/remove

export const REMOVAL_BLOCK_REASONS = ['map_in_use', 'map_unknown'] as const;

// Why the item cannot be removed at all. `map_unknown`: it could not be checked whether the item
// provides a map that is in use, and when in doubt the protection wins.
export const RemovalBlock = z.discriminatedUnion('reason', [
  z.strictObject({ reason: z.literal('map_in_use'), maps: z.array(z.string()) }),
  z.strictObject({ reason: z.literal('map_unknown') }),
]);
export type RemovalBlock = z.infer<typeof RemovalBlock>;

// An installed item that asks for a Mod ID of the one being removed. It does not block.
export const Dependent = z.strictObject({ workshopId: WorkshopId, title: z.string() });
export type Dependent = z.infer<typeof Dependent>;

export const RemovalCheckResponse = z.strictObject({
  workshopId: WorkshopId,
  title: z.string(),
  // The Mod IDs that leave Mods= (the ones another item also offers stay).
  modIds: z.array(z.string()),
  blocked: RemovalBlock.nullable(),
  dependents: z.array(Dependent),
  // The last backup with success, in the window the backup module calls recent.
  backup: z.strictObject({ recent: z.boolean(), lastSuccessAt: z.iso.datetime().nullable() }),
  // `apply_now`: the server is off, the copy is made and the file is written in the same request.
  outcome: z.enum(INSTALL_OUTCOMES),
});
export type RemovalCheckResponse = z.infer<typeof RemovalCheckResponse>;

// `acknowledgeDataLoss`: the person read that items, vehicles and buildings of the mod may vanish
// from the saved world.
export const RemoveModRequest = withPasswordConfirmation(
  z.strictObject({ acknowledgeDataLoss: z.literal(true) }),
);
export type RemoveModRequest = z.infer<typeof RemoveModRequest>;

export const RemoveModResponse = SubmitResult.extend({ dependents: z.array(Dependent) });
export type RemoveModResponse = z.infer<typeof RemoveModResponse>;

// The `details` of the errors of the removal.
export const ModProvidesMapDetails = z.strictObject({
  reason: z.enum(REMOVAL_BLOCK_REASONS),
  maps: z.array(z.string()),
});
export type ModProvidesMapDetails = z.infer<typeof ModProvidesMapDetails>;
export const NoRecentBackupDetails = z.strictObject({ lastBackupAt: z.iso.datetime().nullable() });
export type NoRecentBackupDetails = z.infer<typeof NoRecentBackupDetails>;
