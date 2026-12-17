import type { AutoShutdownState } from '@dz/shared';
import type { QueryClient } from '@tanstack/react-query';

import { autoShutdownKeys } from '../keys';

// The `autoshutdown` event carries the whole state, so it replaces the one on screen.
export function applyAutoShutdown(state: AutoShutdownState, queryClient: QueryClient) {
  queryClient.setQueryData<AutoShutdownState>(autoShutdownKeys.state(), state);
}
