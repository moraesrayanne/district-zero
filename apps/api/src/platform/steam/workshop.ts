import {
  WorkshopId,
  type RequiredItem,
  type WorkshopItemSummary,
  type WorkshopNotFoundDetails,
  type WorkshopSearchQuery,
  type WorkshopSearchResult,
  type WorkshopSort,
} from '@dz/shared';
import { type z } from 'zod';
import { AppError } from '../../core/errors/app-error';
import { type SteamWorkshop, type WorkshopItemSource } from '../../modules/mods/ports';
import { safePreviewUrl } from './hosts';
import { RawDetailsResponse, RawQueryResponse, type RawItem } from './raw';

export const PROJECT_ZOMBOID_APP_ID = 108600;
export const STEAM_API_URL = 'https://api.steampowered.com';
export const REQUEST_TIMEOUT_MS = 10_000;

const FILE_TYPE_ITEM = 0;
const FILE_TYPE_COLLECTION = 2;
const RESULT_OK = 1;
const VISIBILITY_PUBLIC = 0;

// The order of our contract to the EPublishedFileQueryType of the Steam.
const QUERY_TYPES: Record<WorkshopSort, number> = {
  relevance: 12, // RankedByTextSearch
  popular: 3, // RankedByTrend
  subscriptions: 9, // RankedByTotalUniqueSubscriptions
  recent: 1, // RankedByPublicationDate
  updated: 21, // RankedByLastUpdatedDate
};

export interface SteamWorkshopOptions {
  // null: no key was configured, so every call answers STEAM_UNAVAILABLE without leaving.
  apiKey: string | null;
  fetch?: typeof fetch;
  timeoutMs?: number;
  baseUrl?: string;
}

// The message of an error never carries the address, which holds the key.
function unavailable(): AppError {
  return new AppError('STEAM_UNAVAILABLE', 'The Steam did not answer properly');
}

function notFound(reason: WorkshopNotFoundDetails['reason']): AppError {
  return new AppError('WORKSHOP_ITEM_NOT_FOUND', 'The item is not on the Workshop of the game', {
    details: { reason },
  });
}

function summaryOf(item: RawItem): WorkshopItemSummary | null {
  const id = WorkshopId.safeParse(item.publishedfileid);
  if (!id.success) return null;
  return {
    workshopId: id.data,
    title: item.title ?? '',
    previewUrl: safePreviewUrl(item.preview_url),
    shortDescription: item.short_description ?? '',
    subscriptions: Math.max(0, Math.trunc(item.subscriptions ?? 0)),
    updatedAt: new Date((item.time_updated ?? 0) * 1000).toISOString(),
    tags: (item.tags ?? []).map(({ tag }) => tag),
  };
}

function whyUnavailable(item: RawItem): WorkshopNotFoundDetails['reason'] | null {
  if (item.result !== RESULT_OK) return 'unavailable';
  if (item.file_type === FILE_TYPE_COLLECTION) return 'collection';
  if (item.consumer_appid !== PROJECT_ZOMBOID_APP_ID) return 'other_app';
  if (item.banned === true || (item.visibility ?? VISIBILITY_PUBLIC) !== VISIBILITY_PUBLIC) {
    return 'unavailable';
  }
  return null;
}

export function createSteamWorkshop(options: SteamWorkshopOptions): SteamWorkshop {
  const {
    apiKey,
    fetch: fetcher = fetch,
    timeoutMs = REQUEST_TIMEOUT_MS,
    baseUrl = STEAM_API_URL,
  } = options;

  async function call<T extends z.ZodType>(
    method: string,
    params: URLSearchParams,
    schema: T,
  ): Promise<z.output<T>> {
    if (apiKey === null) throw unavailable();
    params.set('key', apiKey);

    let body: unknown;
    try {
      const response = await fetcher(
        `${baseUrl}/IPublishedFileService/${method}/v1/?${params.toString()}`,
        {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
      if (!response.ok) throw unavailable();
      body = await response.json();
    } catch {
      // Network, timeout, refused key or a body that is not JSON: the cause may hold the address.
      throw unavailable();
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) throw unavailable();
    return parsed.data;
  }

  const baseParams = () =>
    new URLSearchParams({
      appid: String(PROJECT_ZOMBOID_APP_ID),
      return_tags: 'true',
      return_metadata: 'true',
      return_previews: 'true',
    });

  async function titlesOf(ids: string[]): Promise<RequiredItem[]> {
    if (ids.length === 0) return [];
    const params = new URLSearchParams();
    ids.forEach((id, index) => params.set(`publishedfileids[${index}]`, id));
    const { response } = await call('GetDetails', params, RawDetailsResponse);
    const byId = new Map(
      (response.publishedfiledetails ?? []).map((item) => [item.publishedfileid, item]),
    );

    return ids.flatMap((id) => {
      const parsed = WorkshopId.safeParse(id);
      if (!parsed.success) return [];
      const found = byId.get(id);
      const title = found?.result === RESULT_OK && found.title ? found.title : null;
      return [{ workshopId: parsed.data, title }];
    });
  }

  return {
    async search(query: WorkshopSearchQuery): Promise<WorkshopSearchResult> {
      const params = baseParams();
      params.set('query_type', String(QUERY_TYPES[query.sort]));
      params.set('page', String(query.page));
      params.set('numperpage', String(query.perPage));
      params.set('filetype', String(FILE_TYPE_ITEM));
      params.set('return_short_description', 'true');
      params.set('return_children', 'false');
      if (query.q !== '') params.set('search_text', query.q);

      const { response } = await call('QueryFiles', params, RawQueryResponse);
      const items = (response.publishedfiledetails ?? []).flatMap((item) => {
        const summary = summaryOf(item);
        return summary ? [summary] : [];
      });
      return {
        items,
        total: response.total ?? items.length,
        page: query.page,
        perPage: query.perPage,
      };
    },

    async details(workshopId: string): Promise<WorkshopItemSource> {
      const params = new URLSearchParams({
        'publishedfileids[0]': workshopId,
        includechildren: 'true',
        includetags: 'true',
        short_description: 'false',
      });
      const { response } = await call('GetDetails', params, RawDetailsResponse);
      const item = response.publishedfiledetails?.find(
        (candidate) => candidate.publishedfileid === workshopId,
      );
      if (!item) throw notFound('unavailable');

      const reason = whyUnavailable(item);
      if (reason) throw notFound(reason);
      const summary = summaryOf(item);
      if (!summary) throw notFound('unavailable');

      const requiredItems = await titlesOf(
        (item.children ?? []).map((child) => child.publishedfileid),
      );
      return {
        ...summary,
        description: item.file_description ?? '',
        requiredItems,
        appMatches: true,
      };
    },
  };
}
