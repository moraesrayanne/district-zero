import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { changeFirstAccessPassword } from '../api';
import { destinationFor } from '../destination';
import { authKeys } from '../keys';
import { usePending } from './usePending';

// The new password is saved and the API says the next step: the session goes into the cache, so
// the guards of the next screen do not ask again. Not a useMutation, so the password never sits
// in the query cache.
export function useFirstAccessPassword(redirect: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { isPending, run } = usePending();

  async function submit(newPassword: string) {
    await run(async () => {
      const session = await changeFirstAccessPassword({ newPassword });
      queryClient.setQueryData(authKeys.session, session);
      if (session.state === 'active') {
        await navigate({ href: redirect ?? '/', replace: true });
        return;
      }
      await navigate({ ...destinationFor(session, redirect), replace: true });
    });
  }

  return { submit, isPending };
}
