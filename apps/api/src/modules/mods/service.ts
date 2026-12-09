import {
  type WorkshopItemDetails,
  type WorkshopSearchQuery,
  type WorkshopSearchResult,
} from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { readDescription } from './description';
import { type SteamWorkshop } from './ports';

export const SEARCH_TTL_MS = 60_000;
export const DETAILS_TTL_MS = 10 * 60_000;
export const MAX_CACHE_ENTRIES = 200;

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
}

export function createModsService({
  steam,
  clock,
  maxEntries = MAX_CACHE_ENTRIES,
}: {
  steam: SteamWorkshop;
  clock: Clock;
  // Per kind of answer; the oldest goes first.
  maxEntries?: number;
}): ModsService {
  const searches = createCache<WorkshopSearchResult>(clock, SEARCH_TTL_MS, maxEntries);
  const details = createCache<WorkshopItemDetails>(clock, DETAILS_TTL_MS, maxEntries);

  return {
    async search(query) {
      const key = JSON.stringify([query.q, query.sort, query.page, query.perPage]);
      const cached = searches.get(key);
      if (cached) return cached;

      const result = await steam.search(query);
      searches.set(key, result);
      return result;
    },

    async details(workshopId) {
      const cached = details.get(workshopId);
      if (cached) return cached;

      const { description, ...item } = await steam.details(workshopId);
      const { modIds, mapFolders } = readDescription(description);
      const result = { ...item, modIds, mapFolders };
      details.set(workshopId, result);
      return result;
    },
  };
}
