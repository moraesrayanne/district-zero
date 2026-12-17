import { PlayerHistoryPage } from '@dz/shared';

import { apiRequest } from '@/shared/api/client';

export const playerHistoryApi = {
  // Newest first. `cursor` is the `nextCursor` of the previous page, left as the API made it.
  list: (days: number, cursor: string | undefined, signal?: AbortSignal) => {
    const query = new URLSearchParams({ days: String(days) });
    if (cursor !== undefined) query.set('cursor', cursor);
    return apiRequest({
      method: 'GET',
      path: `/api/players/history?${query.toString()}`,
      response: PlayerHistoryPage,
      signal,
    });
  },
};
