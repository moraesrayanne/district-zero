import { useMutation, useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/shared/api/errors';
import { invalidateChanges } from '@/features/changes';

import { removeMod } from '../api';
import { invalidateInstalledMods } from '../live';

// The list is read again when the removal went in, and also when it says the list was out of date.
const STALE_LIST_CODES = ['MOD_NOT_INSTALLED', 'MOD_HAS_PENDING_CHANGE'];

export function useRemoveMod() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ workshopId, password }: { workshopId: string; password: string }) =>
      removeMod(workshopId, password),
    // The password is a variable of the mutation: it must not outlive the dialog.
    gcTime: 0,
    onSuccess: () =>
      Promise.all([invalidateInstalledMods(queryClient), invalidateChanges(queryClient)]),
    onError: (error) => {
      if (isApiError(error) && STALE_LIST_CODES.includes(error.code)) {
        void invalidateInstalledMods(queryClient);
      }
    },
  });
}
