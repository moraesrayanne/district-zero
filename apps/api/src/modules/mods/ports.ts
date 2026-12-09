import {
  type RequiredItem,
  type WorkshopItemSummary,
  type WorkshopSearchQuery,
  type WorkshopSearchResult,
} from '@dz/shared';

// What the adapter reads about one item before the description is interpreted.
export interface WorkshopItemSource extends WorkshopItemSummary {
  // The text of the page, as the author wrote it (BBCode included).
  description: string;
  requiredItems: RequiredItem[];
  appMatches: boolean;
}

// The only way the API reaches the Workshop of the Steam: the real adapter, the one that answers
// from recorded files and the tests implement it. The JSON of the Steam never goes past it.
export interface SteamWorkshop {
  search(query: WorkshopSearchQuery): Promise<WorkshopSearchResult>;
  // WORKSHOP_ITEM_NOT_FOUND (with the reason) for an item that is gone, private, a collection or of
  // another game; STEAM_UNAVAILABLE when the Steam does not answer properly.
  details(workshopId: string): Promise<WorkshopItemSource>;
}
