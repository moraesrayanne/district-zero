import type { TotpBody } from '@dz/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { submitTotp } from '../api';
import { authKeys } from '../keys';
import { usePending } from './usePending';

// The right code makes the session active: it goes into the cache, so the guards of the next
// screen do not ask again, and the person lands where they were going. Not a useMutation, so the
// code never sits in the query cache.
export function useTotp(redirect: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { isPending, run } = usePending();

  async function submit(body: TotpBody) {
    await run(async () => {
      const session = await submitTotp(body);
      queryClient.setQueryData(authKeys.session, session);
      await navigate({ href: redirect ?? '/', replace: true });
    });
  }

  return { submit, isPending };
}
