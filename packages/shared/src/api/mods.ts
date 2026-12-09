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
