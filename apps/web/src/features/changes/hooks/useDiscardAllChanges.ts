import { useMutation, useQueryClient } from '@tanstack/react-query';

import { discardAllChanges } from '../api';
import { invalidateChanges } from '../live';

// The error is left to the confirmation dialog, which shows it and stays open.
export function useDiscardAllChanges() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: discardAllChanges,
    onSettled: () => invalidateChanges(queryClient),
  });
}
