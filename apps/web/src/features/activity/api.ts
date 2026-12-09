import { ActivityItem, ActivityPage } from '@dz/shared';
import { z } from 'zod';

import { apiRequest } from '@/shared/api/client';

// The action is read as text here: a front that was left open after a publication must not
// refuse a whole page because of one type it does not know yet (it says "fez uma ação").
export const TimelinePage = ActivityPage.extend({
  items: z.array(ActivityItem.extend({ action: z.string() })),
});
export type TimelinePage = z.infer<typeof TimelinePage>;
export type TimelineItem = TimelinePage['items'][number];

export const activityApi = {
  // Newest first. `cursor` is the `nextCursor` of the previous page, left as the API made it.
  list: (cursor: string | undefined, signal?: AbortSignal, limit?: number) => {
    const query = new URLSearchParams();
    if (cursor !== undefined) query.set('cursor', cursor);
    if (limit !== undefined) query.set('limit', String(limit));
    const text = query.toString();
    return apiRequest({
      method: 'GET',
      path: text === '' ? '/api/activity' : `/api/activity?${text}`,
      response: TimelinePage,
      signal,
    });
  },
};
