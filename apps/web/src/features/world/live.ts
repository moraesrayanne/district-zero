import type { QueryClient } from '@tanstack/react-query';

import { worldKeys } from './keys';

// The stream only says that the pending changes moved: the options are read again, and what the
// person has typed and not saved stays on the page (it is not part of the query).
export function invalidateWorld(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: worldKeys.all });
}
