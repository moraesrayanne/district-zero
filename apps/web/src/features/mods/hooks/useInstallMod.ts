import { useMutation, useQueryClient } from '@tanstack/react-query';

import { invalidateChanges } from '@/features/changes';

import { installMod } from '../api';
import { invalidateInstalledMods } from '../live';

export function useInstallMod() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: installMod,
    onSuccess: () =>
      Promise.all([invalidateInstalledMods(queryClient), invalidateChanges(queryClient)]),
  });
}
