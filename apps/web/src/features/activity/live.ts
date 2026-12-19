import type { QueryClient } from '@tanstack/react-query';

import { activityKeys } from './keys';

// The `activity` event only says that something was recorded: what is on screen is read again.
// The loaded pages are refetched from the first one on (each cursor comes from the page before),
// so a new action at the top never leaves a hole between two pages.
export function invalidateActivity(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: activityKeys.all });
}
