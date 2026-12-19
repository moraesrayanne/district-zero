import type { QueryClient } from '@tanstack/react-query';

import { backupsKeys } from './keys';

// The `alerts` event says that the backup changed state (it starts, ends or fails): the list is
// read again. A list that nobody has opened is not in the cache, so this costs nothing then.
export function invalidateBackups(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: backupsKeys.runs() });
}
