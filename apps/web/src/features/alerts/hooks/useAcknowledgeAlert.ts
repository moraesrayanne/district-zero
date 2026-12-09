import { useMutation, useQueryClient } from '@tanstack/react-query';

import { acknowledgeAlert } from '../api';
import { alertsKeys } from '../keys';

// No optimistic update: the banner shows "loading" and goes away when the event `alerts` arrives.
// The error is left to the banner, which shows it. The list is read again at the end in case the
// event was missed.
export function useAcknowledgeAlert() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: acknowledgeAlert,
    onSettled: () => queryClient.invalidateQueries({ queryKey: alertsKeys.all }),
  });
}
