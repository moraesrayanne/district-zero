import { useMutation, useQueryClient } from '@tanstack/react-query';

import { undoLastChanges } from '../api';
import { invalidateChanges } from '../live';

// The errors are left to the password dialog, which shows them and stays open.
export function useUndoLastChanges() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: undoLastChanges,
    onSettled: () => invalidateChanges(queryClient),
  });
}
