import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';

import { ApiError } from '@/shared/api/errors';

import { logout } from '../api';
import { authKeys } from '../keys';

// Ends the session, then leaves the signed-in area: the screen unmounts there, and that is what
// closes the SSE connection. The cache is emptied only after that, so nothing refetches on the
// way out.
export function useLogout() {
  const queryClient = useQueryClient();
  const router = useRouter();

  const { mutate, isPending } = useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      // Without this the login screen would still read the old session and send the person back.
      queryClient.setQueryData(authKeys.session, { state: 'anonymous' });
      await router.navigate({ to: '/login', search: { redirect: undefined, reason: undefined } });
      queryClient.clear();
    },
    onError: (error) => {
      // Loaded now, not up front: the toast library stays out of the first load.
      void import('@/shared/ui/primitives/sonner').then(({ toast }) => {
        toast.error('Não foi possível sair', {
          description: error instanceof ApiError ? error.message : undefined,
        });
      });
    },
  });

  return { signOut: () => mutate(), isSigningOut: isPending };
}
