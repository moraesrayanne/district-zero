import { useQuery, useQueryClient } from '@tanstack/react-query';

import { modsKeys } from '../keys';

const NONE: string[] = [];

// The stream fills this entry (live.ts); there is nothing to fetch, so it never runs a request.
export function useNewlyFailed() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: modsKeys.newlyFailed(),
    queryFn: () => NONE,
    enabled: false,
    initialData: NONE,
    staleTime: Infinity,
  });

  return {
    modIds: data,
    dismiss: () => {
      queryClient.setQueryData(modsKeys.newlyFailed(), NONE);
    },
  };
}
