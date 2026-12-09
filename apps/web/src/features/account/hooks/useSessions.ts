import { useQuery, useQueryClient } from '@tanstack/react-query';

import { listSessions } from '../api';
import { accountKeys } from '../keys';

// The sessions change from outside this screen (another browser signs out, one expires), so the
// list is asked again each time the screen opens.
export function useAccountSessions() {
  return useQuery({
    queryKey: accountKeys.sessions(),
    queryFn: ({ signal }) => listSessions(signal),
  });
}

// Every action of the screen redoes the list: the other sessions may have ended.
export function useRefreshSessions() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: accountKeys.sessions() });
}
