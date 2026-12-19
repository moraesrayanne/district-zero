import { useMutation, useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/shared/api/errors';
import { toast } from '@/shared/ui/primitives/sonner';

import { discardChange } from '../api';
import { invalidateChanges } from '../live';

export function useDiscardChange() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: discardChange,
    onError: (error) => {
      // Someone applied or discarded it first: the list is read again below.
      if (isApiError(error) && error.code === 'CHANGE_NOT_PENDING') {
        toast.info('Essa mudança já não estava pendente. A lista foi atualizada.');
        return;
      }
      toast.error(isApiError(error) ? error.message : 'Não foi possível descartar a mudança.');
    },
    onSettled: () => invalidateChanges(queryClient),
  });
}
