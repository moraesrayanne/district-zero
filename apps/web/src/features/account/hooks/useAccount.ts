import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { accountKeys } from '../keys';
import { getAccountRepository } from '../repository';
import type { ChangePasswordRequest } from '../types';

// The server state lives in the query cache, like every other (ADR-0007): nothing on screen
// reads the repository directly.
export function useAccountOverview() {
  return useQuery({
    queryKey: accountKeys.overview(),
    queryFn: () => getAccountRepository().getOverview(),
    staleTime: Infinity,
  });
}

export function useAccountActions() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: accountKeys.overview() });

  const changePassword = useMutation({
    mutationFn: (request: ChangePasswordRequest) => getAccountRepository().changePassword(request),
    onSuccess: refresh,
  });
  const endSession = useMutation({
    mutationFn: (id: string) => getAccountRepository().endSession(id),
    onSuccess: refresh,
  });
  const endOtherSessions = useMutation({
    mutationFn: () => getAccountRepository().endOtherSessions(),
    onSuccess: refresh,
  });

  return { changePassword, endSession, endOtherSessions };
}
