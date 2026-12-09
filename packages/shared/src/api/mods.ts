import { z } from 'zod';
import { WorkshopId } from '../domain/changes';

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
export const WorkshopItemDetails = WorkshopItemSummary.extend({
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
