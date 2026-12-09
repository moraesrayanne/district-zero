import type { WorkshopSearchQuery } from '@dz/shared';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';

import { queryFromSearch, type ModsTab } from '../utils/search';

// The search of the Workshop lives in the address (?q=&sort=&page=&perPage=), so going back,
// reloading and sharing the link keep the same list. Changing the text, the order or the size of
// the page goes back to page 1.
export function useWorkshopSearchParams() {
  const search = useSearch({ from: '/mods' });
  const navigate = useNavigate({ from: '/mods' });
  const { q, sort, page, perPage } = queryFromSearch(search);
  const query = useMemo<WorkshopSearchQuery>(
    () => ({ q, sort, page, perPage }),
    [q, sort, page, perPage],
  );

  const change = useCallback(
    (patch: Partial<WorkshopSearchQuery>, options: { replace?: boolean } = {}) => {
      const resetsPage = patch.page === undefined;
      void navigate({
        search: (previous) => ({
          ...previous,
          ...patch,
          // The default is kept out of the address.
          q: patch.q === '' ? undefined : (patch.q ?? previous.q),
          page: resetsPage ? undefined : patch.page === 1 ? undefined : patch.page,
        }),
        replace: options.replace ?? false,
      });
    },
    [navigate],
  );

  const setTab = useCallback(
    (tab: ModsTab) => {
      void navigate({ search: (previous) => ({ ...previous, tab }), replace: true });
    },
    [navigate],
  );

  return { query, tab: search.tab ?? 'workshop', change, setTab };
}
