import type { QueryClient } from '@tanstack/react-query';

import { changesKeys } from './keys';

// The stream only says that the pending changes moved: the list is read again.
export function invalidateChanges(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: changesKeys.all });
}
