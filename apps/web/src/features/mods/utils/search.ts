import { WORKSHOP_SORTS, type WorkshopSearchQuery, type WorkshopSort } from '@dz/shared';

export type ModsTab = 'workshop' | 'installed';

export const PER_PAGE_OPTIONS = [12, 24, 48] as const;

export const DEFAULT_QUERY: WorkshopSearchQuery = {
  q: '',
  sort: 'relevance',
  page: 1,
  perPage: PER_PAGE_OPTIONS[0],
};

// What the address of the screen keeps. A key that is absent means the default, so the address of
// an untouched screen stays clean.
export interface ModsSearch {
  tab?: ModsTab;
  q?: string;
  sort?: WorkshopSort;
  page?: number;
  perPage?: number;
}

const MAX_TEXT = 100;

function asPositiveInteger(value: unknown): number | undefined {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number >= 1 ? number : undefined;
}

// A value that does not fit falls to the default, never to an error: an address typed by hand or
// kept from an older version must still open the screen.
export function parseModsSearch(raw: Record<string, unknown>): ModsSearch {
  const { tab, q, sort } = raw;
  const text = typeof q === 'string' ? q.trim().slice(0, MAX_TEXT) : '';
  const page = asPositiveInteger(raw.page);
  const perPage = asPositiveInteger(raw.perPage);

  return {
    tab: tab === 'installed' || tab === 'workshop' ? tab : undefined,
    q: text === '' ? undefined : text,
    sort: WORKSHOP_SORTS.find((candidate) => candidate === sort),
    page: page === undefined || page === 1 ? undefined : page,
    perPage: PER_PAGE_OPTIONS.find((candidate) => candidate === perPage),
  };
}

export function queryFromSearch(search: ModsSearch): WorkshopSearchQuery {
  return {
    q: search.q ?? DEFAULT_QUERY.q,
    sort: search.sort ?? DEFAULT_QUERY.sort,
    page: search.page ?? DEFAULT_QUERY.page,
    perPage: search.perPage ?? DEFAULT_QUERY.perPage,
  };
}
